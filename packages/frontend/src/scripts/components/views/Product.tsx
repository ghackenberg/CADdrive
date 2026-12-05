import * as React from 'react'
import { useContext, useEffect } from 'react'
import { useHistory } from 'react-router'
import { NavLink } from 'react-router-dom'

import { LoadingView } from './Loading'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import { useProducts } from '../../hooks/list'
import { useModalRoute } from '../../hooks/useModalRoute'
import { ToggleSwitch } from '../controls/ToggleSwitch'
import { GlobeIcon, LockIcon } from '../icons/EditorIcons'
import { LegalFooter } from '../snippets/LegalFooter'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { ProductImageWidget } from '../widgets/ProductImage'

import ProductIcon from '/src/images/product.png'

export function resolvePublicFilterFromSearch(search?: string | null): 'true' | 'false' {
    return new URLSearchParams(search || '').get('public') === 'false' ? 'false' : 'true'
}

export function buildPublicFilterSearch(
    currentSearch: string | undefined | null,
    showPrivate: boolean
): string {
    const params = new URLSearchParams(currentSearch || '')
    params.set('public', showPrivate ? 'false' : 'true')
    const serialized = params.toString()
    return serialized ? `?${serialized}` : ''
}

export const ProductView = () => {

    // CONTEXTS

    const userContext = useContext(UserContext)
    const contextUser = userContext?.contextUser
    const versionContext = useContext(VersionContext)
    const setContextVersion = versionContext?.setContextVersion

    // LOCATION & HISTORY

    const history = useHistory()
    const { pathname, search, hash, state } = useDisplayLocation()
    const { modalLink } = useModalRoute()

    // QUERY

    const _public = resolvePublicFilterFromSearch(search)

    // ENTITIES

    const products = useProducts(_public)

    // EFFECTS

    useEffect(() => {
        if (setContextVersion) {
            setContextVersion(undefined)
        }
    })

    // HANDLERS

    const handleVisibilityChange = React.useCallback((showPrivate: boolean) => {
        const nextSearch = buildPublicFilterSearch(search, showPrivate)
        if (nextSearch !== (search || '')) {
            history.replace({
                pathname: pathname || '/products',
                search: nextSearch,
                hash,
                state
            })
        }
    }, [hash, history, pathname, search, state])

    // RETURN

    return (
        <main className="view product">
            <div>
                <div className='header'>
                    <div className='product-header-actions'>
                        {contextUser ? (
                            <NavLink to={modalLink(`/products/new/settings?public=${_public}`)} className='button fill green block-when-responsive'>
                                <strong>New</strong> product
                            </NavLink>
                        ) : (
                            <NavLink to='/auth/email' className='button fill green block-when-responsive'>
                                <strong>New</strong> product <span className='badge'>requires login</span>
                            </NavLink>
                        )}
                        <ToggleSwitch
                            checked={_public === 'false'}
                            onChange={handleVisibilityChange}
                            offLabel='Public products'
                            onLabel='Private products'
                            offIcon={<GlobeIcon size={15}/>}
                            onIcon={<LockIcon size={15}/>}
                            tone='dual'
                            surface='pill'
                            ariaLabel='Product visibility filter'
                        />
                    </div>
                    <p className='product-intro'>
                        Easy brick-based 3D design for beginners, kids, and teams — build ideas, test if they hold, and try variants with zero CAD jargon.
                    </p>
                </div>
                { products ? (
                    products.length == 0 ? (
                        <div className='main center'>
                            <div>
                                <img src={ProductIcon}/>
                                <p>No <strong>{_public == 'true' ? 'public' : 'private'}</strong> products found.</p>
                            </div>
                        </div>
                    ) : (
                        <div className='main'>
                            <div className='widget product_list'>
                                {products.reverse().map(product => (
                                    <NavLink key={product.productId} to={`/products/${product.productId}`}>
                                        <ProductImageWidget productId={product.productId}/>
                                        <div className="product">
                                            <h2>
                                                {product.name}
                                            </h2>
                                            <p>
                                                {product.description}
                                            </p>
                                        </div>
                                        <div className="count">
                                            {product.versionCount > 0 && <span className="badge">{product.versionCount} version{product.versionCount > 1 && 's'}</span>}
                                            {product.openIssueCount > 0 && <span className="badge">{product.openIssueCount} issue{product.openIssueCount > 1 && 's'}</span>}
                                            {product.openMilestoneCount > 0 && <span className="badge">{product.openMilestoneCount} milestone{product.openMilestoneCount > 1 && 's'}</span>}
                                            {product.memberCount > 1 && <span className="badge">{product.memberCount} members</span>}
                                        </div>
                                        <div className="user">
                                            <ProductUserPicture class='icon small round' productId={product.productId} userId={product.userId}/>
                                            <ProductUserName productId={product.productId} userId={product.userId}/>
                                        </div>
                                    </NavLink>
                                ))}
                            </div>
                        </div>
                    )
                ) : (
                    <LoadingView/>
                ) }
                <LegalFooter/>
            </div>
        </main>
    )

}