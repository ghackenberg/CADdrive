import * as React from 'react'
import { Route, Switch } from 'react-router'

import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { ProductView } from '../views/Product'

const ProductRouter = React.lazy(() => import('./Product'))

const ProductsRouter = () => {
    const displayLocation = useDisplayLocation()

    return (
        <Switch location={displayLocation}>
            <Route path="/products/:productId" component={ProductRouter}/>
            <Route path="/products" component={ProductView}/>
        </Switch>
    )
}

export default ProductsRouter