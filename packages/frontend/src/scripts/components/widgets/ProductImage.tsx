import * as React from 'react'

import { useVersions } from '../../hooks/list'
import { useAuthorizedFileUrl } from '../../hooks/useAuthorizedFileUrl'

import LoadIcon from '/src/images/load.png'
import EmptyIcon from '/src/images/empty.png'

const AuthorizedModelThumbnail = ({ fileId }: { fileId: string }) => {
    const objectUrl = useAuthorizedFileUrl(fileId)
    return objectUrl ? (
        <div style={{ backgroundImage: `url("${objectUrl}")` }} className="model"/>
    ) : (
        <div className="model">
            <img src={LoadIcon} className='icon small position center animation spin app-mono-icon'/>
        </div>
    )
}

export const ProductImageWidget = (props: { productId: string }) => {
    const versions = useVersions(props.productId)
    const latest = versions && versions.length > 0 ? versions[versions.length - 1] : undefined
    return (
        versions ? (
            latest ? (
                latest.imageType ? (
                    <AuthorizedModelThumbnail fileId={`${latest.versionId}.${latest.imageType}`}/>
                ) : (
                    <div className="model">
                        <img src={LoadIcon} className='icon small position center animation spin app-mono-icon'/>
                    </div>
                )
            ) : (
                <div className="model" >
                    <img src={EmptyIcon} className='icon medium position center app-mono-icon'/>
                </div>
            )
        ) : (
            <div className="model" >
                <img src={LoadIcon} className='icon small position center animation spin app-mono-icon'/>
            </div>
        )
    )
}