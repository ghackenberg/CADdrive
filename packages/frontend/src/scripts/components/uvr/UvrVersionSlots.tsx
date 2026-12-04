import * as React from 'react'
import { useParams } from 'react-router'

import { useVersions } from '../../hooks/list'
import { useProductUvrSummaries } from '../../hooks/useProductUvrSummaries'
import { ProductVersionView } from '../views/ProductVersion'

export const ProductVersionWithUvr: React.FC = () => {
    const { productId } = useParams<{ productId: string }>()
    const versions = useVersions(productId)
    const summaries = useProductUvrSummaries(versions)

    return (
        <ProductVersionView
            uvrSummaries={summaries}
        />
    )
}
