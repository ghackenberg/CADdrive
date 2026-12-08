import * as React from 'react'

import { Group, Object3D } from 'three'

import { VersionRead } from 'productboard-common'

import { FileView3D } from './FileView3D'
import { ModelGraphPartDragMeta } from './ModelGraph'
import { VariantSelection } from '../../functions/compareVariants'
import { CompareDiffPartRole, CompareDisplayMode } from '../../functions/modelTreeDiff'

export const VersionView3D = (props: {
    version: VersionRead
    compareVersion?: VersionRead
    splitRatio?: number
    variantCollage?: boolean
    variantSelection?: VariantSelection
    compareVariantSelection?: VariantSelection
    variantTreeSelection?: boolean
    revealObjectRequest?: { objectPath: string; versionId?: string; nonce: number } | null
    hideGraph?: boolean
    graphOpen?: boolean
    onGraphOpenChange?: (open: boolean) => void
    hideInlineGraphToggle?: boolean
    mouse: boolean
    highlighted?: string[]
    marked?: string[]
    selected?: string[]
    compareSelected?: string[]
    preserveOriginalOnMarked?: boolean
    compareDisplayMode?: CompareDisplayMode
    compareRoleMap?: Record<string, CompareDiffPartRole>
    compareCompareRoleMap?: Record<string, CompareDiffPartRole>
    partDragMeta?: ModelGraphPartDragMeta
    onPartTreeDragStart?: (object: Object3D, path: string, event: React.DragEvent<HTMLElement>) => void
    partReferenceDragEnabled?: boolean
    partReferenceDragMode?: boolean
    onPartReferenceDragStart?: (object: Object3D, point: { clientX: number; clientY: number }) => void
    onPartReferenceDragMove?: (object: Object3D, point: { clientX: number; clientY: number }) => void
    onPartReferenceDragEnd?: (object: Object3D, point: { clientX: number; clientY: number }, cancelled: boolean) => void
    onModelsLoaded?: (models: { model?: Group; compareModel?: Group; selectionKey?: string | null; compareSelectionKey?: string | null }) => void
    over?: (object: Object3D) => void
    out?: (object: Object3D) => void
    click?: (object: Object3D) => void
}) => {
    const version = props.version
    const versionId = version.versionId
    const modelType = version.modelType
    const path = `${versionId}.${modelType}`
    const comparePath = props.compareVersion ? `${props.compareVersion.versionId}.${props.compareVersion.modelType}` : undefined
    return (
        <div className="widget version_view_3d">
            <FileView3D
                path={path}
                comparePath={comparePath}
                splitRatio={props.splitRatio}
                variantCollage={props.variantCollage}
                variantSelection={props.variantSelection}
                compareVariantSelection={props.compareVariantSelection}
                variantTreeSelection={props.variantTreeSelection}
                revealObjectRequest={props.revealObjectRequest}
                hideGraph={props.hideGraph}
                graphOpen={props.graphOpen}
                onGraphOpenChange={props.onGraphOpenChange}
                hideInlineGraphToggle={props.hideInlineGraphToggle}
                mouse={props.mouse}
                highlighted={props.highlighted}
                marked={props.marked}
                selected={props.selected}
                compareSelected={props.compareSelected}
                preserveOriginalOnMarked={props.preserveOriginalOnMarked}
                compareDisplayMode={props.compareDisplayMode}
                compareRoleMap={props.compareRoleMap}
                compareCompareRoleMap={props.compareCompareRoleMap}
                partDragMeta={props.partDragMeta}
                onPartTreeDragStart={props.onPartTreeDragStart}
                partReferenceDragEnabled={props.partReferenceDragEnabled}
                partReferenceDragMode={props.partReferenceDragMode}
                onPartReferenceDragStart={props.onPartReferenceDragStart}
                onPartReferenceDragMove={props.onPartReferenceDragMove}
                onPartReferenceDragEnd={props.onPartReferenceDragEnd}
                onModelsLoaded={props.onModelsLoaded}
                over={props.over}
                out={props.out}
                click={props.click}
            />
        </div>
    )
}