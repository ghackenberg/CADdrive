import * as React from 'react'
import { useParams } from 'react-router'

import { VersionRead } from 'productboard-common'

import { useVersions } from '../../hooks/list'
import { isLDrawVersionType, useProductUvrSummaries } from '../../hooks/useProductUvrSummaries'
import { VariantsIcon } from '../icons/EditorIcons'
import { ToolbarButton } from '../toolbar/Toolbar'
import { ProductVersionView } from '../views/ProductVersion'
import { VersionExtraActionContext } from '../views/ProductVersionContent'

export const ProductVersionWithUvr: React.FC = () => {
    const { productId } = useParams<{ productId: string }>()
    const versions = useVersions(productId)
    const summaries = useProductUvrSummaries(versions)

    const versionExtraActions = React.useCallback((
        version: VersionRead,
        context?: VersionExtraActionContext
    ) => {
        if (!isLDrawVersionType(version.modelType)) {
            return null
        }
        const summary = summaries[version.versionId]
        const active = Boolean(context?.variantsActive)
        const title = active
            ? 'Close Variants panel'
            : summary?.isUvr
                ? 'Configure & mix ready-made designs'
                : 'Mix variants in 3D'
        return (
            <ToolbarButton
                label='Variants'
                icon={<VariantsIcon size={16}/>}
                active={active}
                activeTone='accent'
                pressed={active}
                title={title}
                ariaLabel={title}
                className={summary?.isUvr ? 'uvr-active-action' : undefined}
                onClick={event => {
                    event.stopPropagation()
                    context?.onToggleVariants?.(version)
                }}
            />
        )
    }, [summaries])

    return (
        <ProductVersionView
            versionExtraActions={versionExtraActions}
            uvrSummaries={summaries}
        />
    )
}
