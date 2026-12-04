import * as React from 'react'
import { useContext, useEffect, useMemo } from 'react'
import { useParams } from 'react-router'

import { VersionRead } from 'productboard-common'

import { LoadingView } from './Loading'
import {
    clampSplitRatio,
    countModelParts,
    parseCompareVersionIds,
    ProductVersionCompareContent,
    ProductVersionCompareContentProps
} from './ProductVersionCompareContent'
import { orderVersionsNewestFirst } from './ProductVersionContent'
import { VersionContext } from '../../contexts/Version'
import { useAsyncHistory } from '../../hooks/history'
import { useVersions } from '../../hooks/list'
import { useCompactLayout } from '../layout/BorderLayout'
import { ModelGraph } from '../widgets/ModelGraph'
import { VersionView3D } from '../widgets/VersionView3D'

export {
    clampSplitRatio,
    countModelParts,
    parseCompareVersionIds,
    ProductVersionCompareContent,
    ProductVersionCompareContentProps
}

export const ProductVersionCompareView: React.FC = () => {
    const { productId, versionId } = useParams<{ productId: string; versionId: string }>()
    const versions = useVersions(productId)
    const { contextVersion, setContextVersion } = useContext(VersionContext)
    const { goBack, push, replace } = useAsyncHistory()
    const isCompact = useCompactLayout()

    const visibleVersions = useMemo(
        () => (versions ? versions.filter(v => !v.deleted) : []),
        [versions]
    )
    const orderedVersions = useMemo(
        () => orderVersionsNewestFirst(visibleVersions),
        [visibleVersions]
    )
    const { versionA } = useMemo(
        () => parseCompareVersionIds(versionId, orderedVersions),
        [versionId, orderedVersions]
    )

    useEffect(() => {
        if (versionA && contextVersion?.versionId !== versionA.versionId) {
            setContextVersion(versionA)
        }
    }, [versionA, contextVersion, setContextVersion])

    if (!versions) {
        return <LoadingView/>
    }

    const handleSelectVersionPair = (nextA: VersionRead, nextB: VersionRead) => {
        setContextVersion(nextA)
        void replace(`/products/${productId}/versions/${nextA.versionId}+${nextB.versionId}/compare`)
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
            renderModelGraph={model => <ModelGraph model={model}/>}
            onSelectVersionPair={handleSelectVersionPair}
            onClose={handleClose}
        />
    )
}
