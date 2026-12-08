import * as React from 'react'
import { useEffect, useState, useContext } from 'react'

import { Group, Object3D } from 'three'

import { VersionRead } from 'productboard-common'

import {
    downloadVersionFile,
    isWideModelGraphViewport,
    LiveModelStage,
    LiveModelStageToolbar
} from './LiveModelStage'
import { VersionView3D } from './VersionView3D'
import { VersionContext } from '../../contexts/Version'
import { VariantSelection } from '../../functions/compareVariants'
import { collectParts } from '../../functions/markdown'
import { useVersions, useComments } from '../../hooks/list'
import { useModalRoute } from '../../hooks/useModalRoute'
import { PartIcon } from '../icons/EditorIcons'
import { ToolbarButton, ToolbarDropdownItem } from '../toolbar/Toolbar'

import EmptyIcon from '/src/images/empty.png'
import LoadIcon from '/src/images/load.png'

interface Part {
    productId: string
    versionId: string
    objectPath: string
    objectName: string
}

export interface ProductView3DToolbarContext {
    productId: string
    versions: VersionRead[]
    activeVersion?: VersionRead
    graphOpen: boolean
    setGraphOpen: (open: boolean) => void
    toggleGraph: () => void
    onSelectVersion: (versionId: string) => void
    onOpenModelSettings: () => void
    onDownloadModel: () => void
}

export const ProductView3D = (props: {
    productId: string
    issueId?: string
    mouse: boolean
    hideVersionSelect?: boolean
    variantCollage?: boolean
    variantSelection?: VariantSelection
    variantTreeSelection?: boolean
    revealObjectRequest?: { objectPath: string; versionId?: string; nonce: number } | null
    hideGraph?: boolean
    compareVersion?: VersionRead
    splitRatio?: number
    graphOpen?: boolean
    onGraphOpenChange?: (open: boolean) => void
    contextActions?: ToolbarDropdownItem[]
    renderToolbar?: (context: ProductView3DToolbarContext) => React.ReactNode
    stageOverlays?: React.ReactNode
    highlighted?: Part[]
    marked?: Part[]
    selected?: Part[]
    preserveOriginalOnMarked?: boolean
    enablePartDrag?: boolean
    partReferenceDragMode?: boolean
    onTogglePartReferenceDragMode?: () => void
    onPartReferenceDragStart?: (version: VersionRead, object: Object3D, point: { clientX: number; clientY: number }) => void
    onPartReferenceDragMove?: (version: VersionRead, object: Object3D, point: { clientX: number; clientY: number }) => void
    onPartReferenceDragEnd?: (version: VersionRead, object: Object3D, point: { clientX: number; clientY: number }, cancelled: boolean) => void
    onModelsLoaded?: (models: { model?: Group, compareModel?: Group, version?: VersionRead }) => void
    over?: (version: VersionRead, object: Object3D) => void
    out?: (version: VersionRead, object: Object3D) => void
    click?: (version: VersionRead, object: Object3D) => void
}) => {
    const { productId, issueId, onGraphOpenChange, onModelsLoaded } = props

    // CONTEXTS

    const { contextVersion, setContextVersion } = useContext(VersionContext)

    // HOOKS

    const versions = useVersions(productId)
    const comments = useComments(productId, issueId)
    const { openModal } = useModalRoute()

    // INITIAL STATES

    const commentsParts = comments ? comments.map(comment => collectParts(comment.text)) : []
    const parts = commentsParts ? commentsParts.reduce((a, b) => a.concat(b), []) : []
    const partsId = parts.map(part => `${part.productId}/${part.versionId}/${part.objectPath}`).reduce((a, b) => `${a}#${b}`, '')

    const initialHighlighted = parts.concat(props.highlighted || []).filter(part => contextVersion && part.versionId == contextVersion.versionId).map(part => part.objectPath)
    const initialMarked = (props.marked || []).filter(part => contextVersion && part.versionId == contextVersion.versionId).map(part => part.objectPath)
    const initialSelected = (props.selected || []).filter(part => contextVersion && part.versionId == contextVersion.versionId).map(part => part.objectPath)

    // STATES

    const [highlighted, setHighlighted] = useState(initialHighlighted)
    const [marked, setMarked] = useState(initialMarked)
    const [selected, setSelected] = useState(initialSelected)
    const [internalGraphOpen, setInternalGraphOpen] = useState<boolean>(() => isWideModelGraphViewport())

    const isControlledGraph = props.graphOpen !== undefined
    const resolvedGraphOpen = props.hideGraph
        ? false
        : (isControlledGraph ? Boolean(props.graphOpen) : internalGraphOpen)

    // EFFECTS

    const sortedVersions = React.useMemo(() => {
        if (!versions) {
            return undefined
        }
        return versions.filter(v => !v.deleted).sort((a, b) => (
            a.major - b.major || a.minor - b.minor || a.patch - b.patch || a.created - b.created
        ))
    }, [versions])

    const versionOptions = React.useMemo(
        () => (sortedVersions ? [...sortedVersions].reverse() : []),
        [sortedVersions]
    )

    const activeVersion = React.useMemo(() => {
        if (!sortedVersions || sortedVersions.length === 0) {
            return undefined
        }
        if (contextVersion && sortedVersions.some(v => v.versionId === contextVersion.versionId)) {
            return contextVersion
        }
        return undefined
    }, [sortedVersions, contextVersion])

    useEffect(() => {
        if (sortedVersions && sortedVersions.length > 0 && !activeVersion) {
            setContextVersion(sortedVersions[sortedVersions.length - 1])
        }
    }, [sortedVersions, activeVersion, setContextVersion])

    useEffect(() => {
        setHighlighted(parts.concat(props.highlighted || []).filter(part => activeVersion && part.versionId == activeVersion.versionId).map(part => part.objectPath))
    }, [activeVersion, partsId, props.highlighted])
    useEffect(() => {
        setMarked((props.marked || []).filter(part => activeVersion && part.versionId == activeVersion.versionId).map(part => part.objectPath))
    }, [activeVersion, props.marked])
    useEffect(() => {
        setSelected((props.selected || []).filter(part => activeVersion && part.versionId == activeVersion.versionId).map(part => part.objectPath))
    }, [activeVersion, props.selected])

    // FUNCTIONS

    const handleGraphOpenChange = React.useCallback((nextOpen: boolean) => {
        if (props.hideGraph) {
            return
        }
        if (!isControlledGraph) {
            setInternalGraphOpen(nextOpen)
        }
        onGraphOpenChange?.(nextOpen)
    }, [isControlledGraph, onGraphOpenChange, props.hideGraph])

    const handleToggleGraph = React.useCallback(() => {
        handleGraphOpenChange(!resolvedGraphOpen)
    }, [handleGraphOpenChange, resolvedGraphOpen])

    const handleSelectVersion = React.useCallback((versionId: string) => {
        const version = sortedVersions?.find(item => item.versionId === versionId)
        if (version) {
            setContextVersion(version)
        }
    }, [setContextVersion, sortedVersions])

    const handleOpenModelSettings = React.useCallback(() => {
        if (!activeVersion || !productId || productId === 'new') {
            return
        }
        openModal(`/products/${productId}/versions/${activeVersion.versionId}/settings`)
    }, [activeVersion, openModal, productId])

    const handleDownloadModel = React.useCallback(() => {
        if (!activeVersion || !productId || productId === 'new') {
            return
        }
        void downloadVersionFile(productId, activeVersion).catch(err => {
            console.error(`Failed to download 3D model "${activeVersion.versionId}.${activeVersion.modelType}":`, err)
        })
    }, [activeVersion, productId])

    const handleModelsLoaded = React.useCallback((models: { model?: Group, compareModel?: Group }) => {
        onModelsLoaded?.({ ...models, version: activeVersion })
    }, [activeVersion, onModelsLoaded])

    const partDragMeta = React.useMemo(() => {
        if (!props.enablePartDrag || !activeVersion) {
            return undefined
        }
        return {
            productId,
            versionId: activeVersion.versionId,
            versionLabel: `${activeVersion.major}.${activeVersion.minor}.${activeVersion.patch}`
        }
    }, [activeVersion, productId, props.enablePartDrag])

    // RETURN

    const dragPartToolbarToggle = props.onTogglePartReferenceDragMode ? (
        <ToolbarButton
            label='Pick/Drag part'
            icon={<PartIcon size={16}/>}
            active={Boolean(props.partReferenceDragMode)}
            pressed={Boolean(props.partReferenceDragMode)}
            disabled={!activeVersion}
            title='Drag 3D parts into comment (or hold Shift while dragging)'
            onClick={props.onTogglePartReferenceDragMode}
        />
    ) : undefined

    const toolbar = props.renderToolbar
        ? props.renderToolbar({
            productId,
            versions: versionOptions,
            activeVersion,
            graphOpen: resolvedGraphOpen,
            setGraphOpen: handleGraphOpenChange,
            toggleGraph: handleToggleGraph,
            onSelectVersion: handleSelectVersion,
            onOpenModelSettings: handleOpenModelSettings,
            onDownloadModel: handleDownloadModel
        })
        : (productId !== 'new' ? (
            <LiveModelStageToolbar
                productId={productId}
                versions={versionOptions}
                activeVersion={activeVersion}
                hideVersionSelect={props.hideVersionSelect}
                hideGraph={props.hideGraph}
                graphOpen={resolvedGraphOpen}
                onToggleGraph={handleToggleGraph}
                onSelectVersion={handleSelectVersion}
                onOpenModelSettings={handleOpenModelSettings}
                onDownloadModel={handleDownloadModel}
                contextActions={props.contextActions}
                trailingControls={dragPartToolbarToggle}
            />
        ) : undefined)

    return (
        <div className='widget product_view_3d'>
            <LiveModelStage toolbar={toolbar} overlays={props.stageOverlays}>
                {props.productId != 'new' && (!sortedVersions || (sortedVersions.length > 0 && !activeVersion)) ? (
                    <img src={LoadIcon} className='icon medium position center animation spin app-mono-icon'/>
                ) : (
                    props.productId != 'new' && sortedVersions && sortedVersions.length > 0 && activeVersion ? (
                        <VersionView3D
                            version={activeVersion}
                            compareVersion={props.compareVersion}
                            splitRatio={props.splitRatio}
                            variantCollage={props.variantCollage}
                            variantSelection={props.variantSelection}
                            variantTreeSelection={props.variantTreeSelection}
                            revealObjectRequest={props.revealObjectRequest}
                            hideGraph={props.hideGraph}
                            graphOpen={resolvedGraphOpen}
                            onGraphOpenChange={props.hideGraph ? undefined : handleGraphOpenChange}
                            hideInlineGraphToggle={true}
                            mouse={props.mouse}
                            highlighted={highlighted}
                            marked={marked}
                            selected={selected}
                            preserveOriginalOnMarked={props.preserveOriginalOnMarked}
                            partDragMeta={partDragMeta}
                            partReferenceDragEnabled={Boolean(props.enablePartDrag)}
                            partReferenceDragMode={Boolean(props.partReferenceDragMode)}
                            onPartReferenceDragStart={props.onPartReferenceDragStart && ((object, point) => props.onPartReferenceDragStart(activeVersion, object, point))}
                            onPartReferenceDragMove={props.onPartReferenceDragMove && ((object, point) => props.onPartReferenceDragMove(activeVersion, object, point))}
                            onPartReferenceDragEnd={props.onPartReferenceDragEnd && ((object, point, cancelled) => props.onPartReferenceDragEnd(activeVersion, object, point, cancelled))}
                            onModelsLoaded={handleModelsLoaded}
                            over={props.over && (object => props.over(activeVersion, object))}
                            out={props.out && (object => props.out(activeVersion, object))}
                            click={props.click && (object => object && props.click(activeVersion, object))}
                        />
                    ) : (
                        <img src={EmptyIcon} className='icon medium position center app-mono-icon'/>
                    )
                )}
            </LiveModelStage>
        </div>
    )
}