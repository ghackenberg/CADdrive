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
            versionExtraActions={versionExtraActions}
        />
    )
}
