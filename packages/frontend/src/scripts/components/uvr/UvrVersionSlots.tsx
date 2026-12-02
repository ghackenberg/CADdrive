import * as React from 'react'
import { useParams } from 'react-router'
import { NavLink } from 'react-router-dom'

import { VersionRead } from 'productboard-common'

import { humanizeUvrIdentifier } from '../../functions/plainLabels'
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
                ? `Configured designs: ${summary.variantNames.map(humanizeUvrIdentifier).join(', ')}`
                : 'Configured product designs'
            return (
                <>
                    <span className='badge blue' title='Configurable product family with mix-and-match options'>Product Family</span>
                    {summary.variantCount > 0 && (
                        <span className='badge' title={variantLabel}>
                            {summary.variantCount} Variant{summary.variantCount === 1 ? '' : 's'}
                        </span>
                    )}
                    {summary.invalidVariantCount > 0 && (
                        <span className='badge red' title='One or more configured designs need a rule fix'>
                            {summary.invalidVariantCount} Needs Fix
                        </span>
                    )}
                </>
            )
        }

        return (
            <span className='badge green' title='Ready-to-build finished design'>Ready Design</span>
        )
    }, [summaries])

    const versionExtraActions = React.useCallback((version: VersionRead) => {
        if (!isLDrawVersionType(version.modelType)) {
            return null
        }
        const summary = summaries[version.versionId]
        const title = summary?.isUvr
            ? 'Configure & mix ready-made designs'
            : 'Open Variant Studio'
        return (
            <NavLink
                title={title}
                aria-label={title}
                className={`version-action-btn ${summary?.isUvr ? 'uvr-active-action' : ''}`.trim()}
                to={`/products/${productId}/versions/${version.versionId}/variants`}
                onClick={event => event.stopPropagation()}
            >
                <VariantsIcon/>
                <span>Variants</span>
            </NavLink>
        )
    }, [productId, summaries])

    return (
        <ProductVersionView
            uvrSummaries={summaries}
            renderVersionBadges={renderVersionBadges}
            versionExtraActions={versionExtraActions}
        />
    )
}
