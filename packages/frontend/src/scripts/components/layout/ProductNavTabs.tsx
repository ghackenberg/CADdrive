import * as React from 'react'
import { useLocation, useParams } from 'react-router'

import { ProductNavTabsContent } from './ProductNavTabsContent'
import { useProduct } from '../../hooks/entity'
import { useNavigationStack } from '../../hooks/navigation'

export { ProductNavTabsContent } from './ProductNavTabsContent'
export type { ProductNavTabsContentProps } from './ProductNavTabsContent'

export const ProductNavTabs: React.FC = () => {
    const { pathname } = useLocation()
    const { productId } = useParams<{ productId: string }>()
    const { navigate } = useNavigationStack()
    const product = useProduct(productId)

    return (
        <ProductNavTabsContent
            productId={productId}
            product={product}
            pathname={pathname}
            onNavigate={navigate}
        />
    )
}
