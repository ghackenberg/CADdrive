import * as React from 'react'
import { useContext, useEffect, useMemo } from 'react'
import { useLocation, useParams } from 'react-router'

import { VersionRead } from 'productboard-common'

import { LoadingView } from './Loading'
import {
    clampSplitRatio,
    countModelParts,
    parseCompareVersionIds,
    ProductVersionCompareContent,
    ProductVersionCompareContentProps
} from './ProductVersionCompareContent'
import { VersionContext } from '../../contexts/Version'
import { resolveCompareUrlSelection } from '../../functions/compareHelpers'
import { useAsyncHistory } from '../../hooks/history'
import { useVersions } from '../../hooks/list'
import { useCompactLayout } from '../layout/BorderLayout'
import { VersionView3D } from '../widgets/VersionView3D'

export {
    clampSplitRatio,
    countModelParts,
    parseCompareVersionIds,
    ProductVersionCompareContent,
    ProductVersionCompareContentProps
}

export const ProductVersionCompareView: React.FC = () => {
    const { search } = useLocation()
    const { productId, versionId } = useParams<{ productId: string; versionId: string }>()
    const versions = useVersions(productId)
    const { contextVersion, setContextVersion } = useContext(VersionContext)
    const { goBack, push, replace } = useAsyncHistory()
    const isCompact = useCompactLayout()

    const urlSelection = useMemo(
        () => resolveCompareUrlSelection(versionId, versions),
        [versionId, versions]
    )
    const contextCandidate = urlSelection.source
        ?? (urlSelection.needsTarget ? urlSelection.singleSourceCandidate : undefined)

    useEffect(() => {
        if (contextCandidate && contextVersion?.versionId !== contextCandidate.versionId) {
            setContextVersion(contextCandidate)
        }
    }, [contextCandidate, contextVersion, setContextVersion])

    if (!versions) {
        return <LoadingView/>
    }

    const handleSelectVersionPair = (nextA: VersionRead, nextB: VersionRead) => {
        setContextVersion(nextA)
        void replace(`/products/${productId}/versions/${nextA.versionId}+${nextB.versionId}/compare${search}`)
    }

    const handleClose = () => {
        if (typeof window !== 'undefined' && window.history.length <= 1) {
            void push(`/products/${productId}/versions`)
            return
        }
        void goBack()
    }

    return (
        <ProductVersionCompareContent
            productId={productId}
            versionIdParam={versionId}
            versions={versions}
            selection={urlSelection}
            isCompact={isCompact}
            renderViewport={({ versionA: modelA, versionB: modelB, splitRatio, onModelsLoaded }) => (
                <VersionView3D
                    version={modelA}
                    compareVersion={modelB}
                    splitRatio={splitRatio}
                    variantCollage={true}
                    hideGraph={true}
                    mouse={true}
                    onModelsLoaded={onModelsLoaded}
                />
            )}
            onSelectVersionPair={handleSelectVersionPair}
            onClose={handleClose}
        />
    )
}
