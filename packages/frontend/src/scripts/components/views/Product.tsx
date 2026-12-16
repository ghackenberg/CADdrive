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
import { GlobeIcon, LockIcon, PlusIcon } from '../icons/EditorIcons'
import { Toolbar, ToolbarButton, ToolbarSpacer } from '../toolbar/Toolbar'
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
                <Toolbar label='Products toolbar'>
                    {contextUser ? (
                        <ToolbarButton
                            variant='success'
                            icon={<PlusIcon size={16}/>}
                            to={modalLink(`/products/new/settings?public=${_public}`)}
                            label={<><strong>New</strong> product</>}
                        />
                    ) : (
                        <ToolbarButton
                            variant='success'
                            icon={<PlusIcon size={16}/>}
                            to={modalLink('/auth/email')}
                            title='Sign in to create a product'
                            label={<><strong>New</strong> product</>}
                        >
                            <span className='badge'>requires login</span>
                        </ToolbarButton>
                    )}
                    <ToolbarSpacer/>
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
                </Toolbar>
                { products ? (
                    products.length == 0 ? (
                        <div className='main center'>
                            <div>
                                <img src={ProductIcon} className='app-mono-icon'/>
                                <p>No <strong>{_public == 'true' ? 'public' : 'private'}</strong> products found.</p>
                            </div>
                        </div>
                    ) : (
                        <div className='main'>
                            <div className='widget product_list'>
                                {[...products].reverse().map(product => (
                                    <NavLink key={product.productId} to={`/products/${product.productId}`}>
                                        <div className="product-card-inner">
                                            <ProductImageWidget productId={product.productId}/>
                                            <div className="product-card-body">
                                                <div className="product">
                                                    <h2>
                                                        {product.name}
                                                    </h2>
                                                    <p>
                                                        {product.description}
                                                    </p>
                                                </div>
                                                <div className="product-card-meta">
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
                                                </div>
                                            </div>
                                        </div>
                                    </NavLink>
                                ))}
                            </div>
                        </div>
                    )
                ) : (
                    <LoadingView/>
                ) }
            </div>
        </main>
    )

}