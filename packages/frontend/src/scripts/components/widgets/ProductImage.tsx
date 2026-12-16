import * as React from 'react'

import { getInitialResolvedTheme, useOptionalTheme } from '../../contexts/Theme'
import { buildVersionVariantCollagePreview, makeVariantPreviewCacheKey } from '../../functions/variantCollage'
import { useVersions } from '../../hooks/list'
import { useAuthorizedFileUrl } from '../../hooks/useAuthorizedFileUrl'
import { isLDrawVersionType, useProductUvrSummaries } from '../../hooks/useProductUvrSummaries'

import EmptyIcon from '/src/images/empty.png'
import LoadIcon from '/src/images/load.png'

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
    const themeContext = useOptionalTheme()
    const resolvedTheme = themeContext?.resolvedTheme ?? getInitialResolvedTheme()
    const versions = useVersions(props.productId)
    const visibleVersions = React.useMemo(
        () => versions?.filter(version => !version.deleted),
        [versions]
    )
    const latest = visibleVersions && visibleVersions.length > 0
        ? visibleVersions[visibleVersions.length - 1]
        : undefined
    const latestTargets = React.useMemo(
        () => (latest ? [latest] : undefined),
        [latest]
    )
    const uvrSummaries = useProductUvrSummaries(latestTargets)
    const latestSummary = latest ? uvrSummaries[latest.versionId] : undefined
    const isMultiVariant = Boolean(
        latest
        && latestSummary?.isUvr
        && latestSummary.variantNames.length >= 2
        && isLDrawVersionType(latest.modelType)
    )

    const [collagePreviews, setCollagePreviews] = React.useState<Record<string, string>>({})
    const [settledCollages, setSettledCollages] = React.useState<Record<string, boolean>>({})

    React.useEffect(() => {
        if (!isMultiVariant || !latest || !latestSummary) {
            return undefined
        }
        let cancelled = false
        const batchKey = makeVariantPreviewCacheKey(latest, resolvedTheme)
        void buildVersionVariantCollagePreview(latest, latestSummary, resolvedTheme).then(dataUrl => {
            if (cancelled) {
                return
            }
            if (dataUrl) {
                setCollagePreviews(prev => ({
                    ...prev,
                    [batchKey]: dataUrl
                }))
            }
            setSettledCollages(prev => ({
                ...prev,
                [batchKey]: true
            }))
        }).catch(() => {
            if (cancelled) {
                return
            }
            setSettledCollages(prev => ({
                ...prev,
                [batchKey]: true
            }))
        })
        return () => {
            cancelled = true
        }
    }, [isMultiVariant, latest, latestSummary, resolvedTheme])

    if (!versions) {
        return (
            <div className="model">
                <img src={LoadIcon} className='icon small position center animation spin app-mono-icon'/>
            </div>
        )
    }

    if (!latest) {
        return (
            <div className="model">
                <img src={EmptyIcon} className='icon medium position center app-mono-icon'/>
            </div>
        )
    }

    if (isMultiVariant) {
        const batchKey = makeVariantPreviewCacheKey(latest, resolvedTheme)
        const collageUrl = collagePreviews[batchKey]
        if (collageUrl) {
            return (
                <div
                    style={{ backgroundImage: `url("${collageUrl}")` }}
                    className="model"
                    data-variant-collage-preview="true"
                />
            )
        }
        if (!settledCollages[batchKey]) {
            return (
                <div className="model">
                    <img src={LoadIcon} className='icon small position center animation spin app-mono-icon'/>
                </div>
            )
        }
    }

    return latest.imageType ? (
        <AuthorizedModelThumbnail fileId={`${latest.versionId}.${latest.imageType}`}/>
    ) : (
        <div className="model">
            <img src={LoadIcon} className='icon small position center animation spin app-mono-icon'/>
        </div>
    )
}