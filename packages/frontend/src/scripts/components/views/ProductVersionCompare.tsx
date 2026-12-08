import * as React from 'react'
import { useContext, useEffect, useMemo, useState } from 'react'
import { useLocation, useParams } from 'react-router'

import { VersionRead } from 'productboard-common'
import { CustomLDrawDocument } from 'productboard-ldraw'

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
import { isLDrawCollagePath, loadLDrawDocumentFromPath } from '../../functions/variantCollage'
import { useAsyncHistory } from '../../hooks/history'
import { useVersions } from '../../hooks/list'
import { useDualCompareSelection } from '../../hooks/useDualCompareSelection'
import { useCompactLayout } from '../layout/BorderLayout'
import { VersionView3D } from '../widgets/VersionView3D'

import LoadIcon from '/src/images/load.png'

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

    const versionA = urlSelection.valid ? urlSelection.source : undefined
    const versionB = urlSelection.valid ? urlSelection.target : undefined
    const pathA = versionA ? `${versionA.versionId}.${versionA.modelType}` : undefined
    const pathB = versionB ? `${versionB.versionId}.${versionB.modelType}` : undefined
    const shouldLoadA = Boolean(pathA && isLDrawCollagePath(pathA))
    const shouldLoadB = Boolean(pathB && isLDrawCollagePath(pathB))
    const needsUvrLoad = shouldLoadA || shouldLoadB
    const pairKey = `${versionA?.versionId ?? ''}+${versionB?.versionId ?? ''}`

    const [uvrState, setUvrState] = useState<{
        pairKey: string
        docA: CustomLDrawDocument | null
        docB: CustomLDrawDocument | null
        loading: boolean
    }>({
        pairKey: '',
        docA: null,
        docB: null,
        loading: false
    })

    useEffect(() => {
        if (!needsUvrLoad) {
            setUvrState(prev => (
                prev.pairKey === pairKey && !prev.loading && prev.docA === null && prev.docB === null
                    ? prev
                    : { pairKey, docA: null, docB: null, loading: false }
            ))
            return undefined
        }

        let cancelled = false
        setUvrState({ pairKey, docA: null, docB: null, loading: true })

        void Promise.all([
            shouldLoadA && pathA ? loadLDrawDocumentFromPath(pathA).catch(() => null) : Promise.resolve(null),
            shouldLoadB && pathB ? loadLDrawDocumentFromPath(pathB).catch(() => null) : Promise.resolve(null)
        ]).then(([docA, docB]) => {
            if (cancelled) {
                return
            }
            setUvrState({
                pairKey,
                docA,
                docB,
                loading: false
            })
        })

        return () => {
            cancelled = true
        }
    }, [needsUvrLoad, pairKey, pathA, pathB, shouldLoadA, shouldLoadB])

    const isUvrPairSettled = !needsUvrLoad || (uvrState.pairKey === pairKey && !uvrState.loading)
    const isUvrLoading = needsUvrLoad && !isUvrPairSettled
    const uvrDocA = uvrState.pairKey === pairKey ? uvrState.docA : null
    const uvrDocB = uvrState.pairKey === pairKey ? uvrState.docB : null

    const dualSelection = useDualCompareSelection({
        pairKey,
        uvrA: uvrDocA,
        uvrB: uvrDocB
    })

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
            dualSelection={dualSelection}
            uvrA={uvrDocA}
            uvrB={uvrDocB}
            isUvrLoading={isUvrLoading}
            isCompact={isCompact}
            renderViewport={({
                versionA: modelA,
                versionB: modelB,
                splitRatio,
                compareDisplayMode,
                compareRoleMap,
                compareCompareRoleMap,
                variantSelection,
                compareVariantSelection,
                selected,
                compareSelected,
                isUvrLoading: viewportLoading,
                onModelsLoaded
            }) => (
                viewportLoading ? (
                    <div className='compare-viewport-loading' role='status' aria-live='polite'>
                        <img src={LoadIcon} className='icon medium animation spin app-mono-icon' alt=''/>
                        <span>Loading options...</span>
                    </div>
                ) : (
                    <VersionView3D
                        version={modelA}
                        compareVersion={modelB}
                        splitRatio={splitRatio}
                        compareDisplayMode={compareDisplayMode}
                        compareRoleMap={compareRoleMap}
                        compareCompareRoleMap={compareCompareRoleMap}
                        variantSelection={variantSelection}
                        compareVariantSelection={compareVariantSelection}
                        selected={selected}
                        compareSelected={compareSelected}
                        hideGraph={true}
                        mouse={true}
                        onModelsLoaded={onModelsLoaded}
                    />
                )
            )}
            onSelectVersionPair={handleSelectVersionPair}
            onClose={handleClose}
        />
    )
}
