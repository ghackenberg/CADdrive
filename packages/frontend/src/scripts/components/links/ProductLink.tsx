import * as React from 'react'
import { NavLink } from 'react-router-dom'

import { ProductRead } from 'productboard-common'

import { useNavigationStack } from '../../hooks/navigation'
import { useModalRoute } from '../../hooks/useModalRoute'

import ProductIcon from '/src/images/product.png'

export const ProductLink = (props: {product?: ProductRead}) => {

    // NAVIGATION

    const { navigate } = useNavigationStack()
    const { modalLink } = useModalRoute()

    // RETURN

    return (
        props.product ? (
            <span>
                <NavLink to={`/products/${props.product.productId}/versions`} onClick={navigate}>
                    <img src={ProductIcon} className='icon small app-mono-icon'/>
                    <span>{props.product.name}</span>
                </NavLink>
            </span>
        ) : (
            <span>
                <NavLink to={modalLink('/products/new/settings')}>
                    <img src={ProductIcon} className='icon small app-mono-icon'/>
                    <span>New product</span>
                </NavLink>
            </span>
        )
    )
}