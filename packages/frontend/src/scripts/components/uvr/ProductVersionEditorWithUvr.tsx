import * as React from 'react'

import { Group, Object3D } from 'three'

import {
    canonicalizeUvrId,
    CustomLDrawDocument,
    deriveUvrVariant,
    isEditableModelObject,
    parseUvrModel,
    UvrModel
} from 'productboard-ldraw'

import { collectUvrSubmodelPaths, UvrEditorPanel, UvrTierTab } from './UvrEditorPanel'
import { serializeCustomLDrawGroup } from '../../functions/editor'
import { humanizeUvrIdentifier } from '../../functions/plainLabels'
import { useFemSimulation } from '../../hooks/useFemSimulation'
import { useModelSimulations } from '../../hooks/useModelSimulations'
import { buildFemEditorSlotBundle } from '../editor/SimulationPanel'
import { VariantsIcon } from '../icons/EditorIcons'
import { ToolbarButton } from '../toolbar/Toolbar'
import { EditorModelState, EditorSlotBridge, EditorSlotBundle, ProductVersionEditorView } from '../views/ProductVersionEditor'

const EMPTY_DOC: CustomLDrawDocument = { version: 2, parts: [], submodels: [] }

function applyVisibilityFilter(activeModel: Group, activeSubmodels: Set<string> | null): void {
    const visit = (node: Object3D) => {
        for (const child of node.children) {
            if (!isEditableModelObject(child)) {
                continue
            }
            if (child.userData?.['isSubmodel']) {
                const subName = String(child.userData['submodel'] || child.name || '')
                if (activeSubmodels === null) {
                    child.visible = true
                    visit(child)
                } else {
                    const isVisible = activeSubmodels.has(subName)
                    child.visible = isVisible
                    if (isVisible) {
                        visit(child)
                    }
                }
            } else {
                child.visible = true
            }
        }
    }
    visit(activeModel)
}

function findSelectionTierTag(selectionPart: Object3D | undefined): { tierLabel: string; friendlyName: string } | null {
    let cur: Object3D | null | undefined = selectionPart
    while (cur) {
        if (cur.userData?.['isSubmodel']) {
            const subName = String(cur.userData['submodel'] || cur.name || '')
            const id = canonicalizeUvrId(subName)
            if (id.startsWith('pt_')) {
                return { tierLabel: 'Brick Group', friendlyName: humanizeUvrIdentifier(id) }
            }
            if (id.startsWith('ft_')) {
                return { tierLabel: 'Part Choice', friendlyName: humanizeUvrIdentifier(id) }
            }
            if (id.startsWith('ct_')) {
                return { tierLabel: 'Design', friendlyName: humanizeUvrIdentifier(id) }
            }
        }
        cur = cur.parent
    }
    return null
}

export const ProductVersionEditorWithUvr: React.FC = () => {
    const [activeTierTab, setActiveTierTab] = React.useState<UvrTierTab>('configs')
    const [previewConfigId, setPreviewConfigId] = React.useState<string | null>(null)
    const [highlightedIds, setHighlightedIds] = React.useState<string[]>([])
    const [editorState, setEditorState] = React.useState<{
        productId: string
        versionId: string
        model: Group | undefined
        modelRevision: number
        hasUnsavedChanges: boolean
        canCreateSimulation: boolean
    }>({
        productId: '',
        versionId: '',
        model: undefined,
        modelRevision: 0,
        hasUnsavedChanges: false,
        canCreateSimulation: false
    })

    const handleModelStateChange = React.useCallback((next: EditorModelState) => {
        setEditorState(prev => (
            prev.productId === next.productId
            && prev.versionId === next.versionId
            && prev.model === next.model
            && prev.modelRevision === next.modelRevision
            && prev.hasUnsavedChanges === next.hasUnsavedChanges
            && prev.canCreateSimulation === next.canCreateSimulation
                ? prev
                : {
                    productId: next.productId,
                    versionId: next.versionId,
                    model: next.model,
                    modelRevision: next.modelRevision,
                    hasUnsavedChanges: next.hasUnsavedChanges,
                    canCreateSimulation: next.canCreateSimulation
                }
        ))
    }, [])

    const femSimulation = useFemSimulation({
        model: editorState.model,
        revision: editorState.modelRevision
    })

    const modelSimulations = useModelSimulations(editorState.productId, editorState.versionId, {
        hasUnsavedModelChanges: editorState.hasUnsavedChanges,
        canCreateSimulation: editorState.canCreateSimulation
    })

    const parsedCacheRef = React.useRef<{ model: Group | undefined; revision: number; uvr: UvrModel }>({
        model: undefined,
        revision: -1,
        uvr: parseUvrModel(EMPTY_DOC)
    })

    const getUvrForBridge = React.useCallback((bridge: EditorSlotBridge): UvrModel => {
        if (!bridge.model) {
            return parseUvrModel(EMPTY_DOC)
        }
        if (parsedCacheRef.current.model === bridge.model && parsedCacheRef.current.revision === bridge.revision) {
            return parsedCacheRef.current.uvr
        }
        const doc = serializeCustomLDrawGroup(bridge.model)
        const uvr = parseUvrModel(doc)
        parsedCacheRef.current = {
            model: bridge.model,
            revision: bridge.revision,
            uvr
        }
        return uvr
    }, [])

    const slotProvider = React.useCallback((bridge: EditorSlotBridge): EditorSlotBundle => {
        const uvrModel = getUvrForBridge(bridge)

        const handlePreviewChange = (nextConfigId: string | null) => {
            setPreviewConfigId(nextConfigId)
            bridge.mutateModel(activeModel => {
                if (!nextConfigId) {
                    applyVisibilityFilter(activeModel, null)
                } else {
                    const derived = deriveUvrVariant(uvrModel, nextConfigId, { allowInvalid: true })
                    applyVisibilityFilter(activeModel, new Set(derived.activeSubmodelNames))
                }
                return false
            })
        }

        const handlePrepareSave = () => {
            setPreviewConfigId(null)
            setHighlightedIds([])
            if (bridge.model) {
                applyVisibilityFilter(bridge.model, null)
            }
        }

        const femBundle = buildFemEditorSlotBundle(bridge, femSimulation, modelSimulations)

        const uvrHighlightedPaths = collectUvrSubmodelPaths(bridge.model, highlightedIds)
        const femHighlightedPaths = femBundle.highlightedPaths ?? []
        const mergedHighlightedPaths = Array.from(new Set([...uvrHighlightedPaths, ...femHighlightedPaths]))
        const highlightedPaths = mergedHighlightedPaths.length > 0 ? mergedHighlightedPaths : undefined

        const extraHistoryTabs = [
            {
                id: 'variants',
                label: 'Variants',
                icon: <VariantsIcon/>,
                badge: uvrModel.isUvrModel ? uvrModel.configurations.length : undefined,
                render: () => (
                    <UvrEditorPanel
                        bridge={bridge}
                        uvrModel={uvrModel}
                        activeTierTab={activeTierTab}
                        onTierTabChange={setActiveTierTab}
                        previewConfigId={previewConfigId}
                        onPreviewConfigChange={handlePreviewChange}
                        highlightedIds={highlightedIds}
                        onHighlightIdsChange={setHighlightedIds}
                    />
                )
            }
        ]

        const activePreviewCfg = previewConfigId
            ? uvrModel.configurations.find(c => c.id === previewConfigId)
            : undefined

        const isFemStateSynced = Boolean(bridge.model && editorState.model === bridge.model)
        const stageStatusPill = (bridge.model && (uvrModel.isUvrModel || isFemStateSynced)) ? (
            <div className='editor-stage-status-pill' role='status'>
                {activePreviewCfg ? (
                    <span>Viewing Design: {humanizeUvrIdentifier(activePreviewCfg.name)}</span>
                ) : uvrModel.isUvrModel ? (
                    <span>
                        Full Kit · {uvrModel.configurations.length} Design{uvrModel.configurations.length === 1 ? '' : 's'}
                    </span>
                ) : femSimulation.status === 'done' && femSimulation.feedback ? (
                    <span>Strength: {femSimulation.feedback.headline}</span>
                ) : (
                    <span>
                        {femSimulation.partCount === 0
                            ? 'Empty mat · Drag bricks to build'
                            : `${femSimulation.partCount} brick${femSimulation.partCount === 1 ? '' : 's'} · Ready to build`}
                    </span>
                )}
            </div>
        ) : undefined

        const tierInfo = findSelectionTierTag(bridge.selection.part)
        const uvrSelectionActions = tierInfo ? (
            <span className='uvr-selection-tier' title={`${tierInfo.tierLabel}: ${tierInfo.friendlyName}`}>
                {tierInfo.tierLabel}: {tierInfo.friendlyName}
            </span>
        ) : bridge.selection.parts.length > 0 ? (
            <ToolbarButton
                label='Make Brick Group'
                icon={<VariantsIcon/>}
                variant='info'
                className='uvr-selection-wrap-btn'
                title='Group selected bricks into a reusable Brick Group'
                ariaLabel='Make Brick Group'
                onClick={() => {
                    setActiveTierTab('parts')
                    bridge.openInspectorTab('variants')
                }}
            />
        ) : null

        const extraSelectionActions = (femBundle.extraSelectionActions || uvrSelectionActions) ? (
            <>
                {femBundle.extraSelectionActions}
                {uvrSelectionActions}
            </>
        ) : undefined

        return {
            extraHistoryTabs: [
                ...extraHistoryTabs,
                ...(femBundle.extraHistoryTabs || [])
            ],
            extraSelectionActions,
            highlightedPaths,
            stageStatusPill,
            simulations: femBundle.simulations,
            onSelectSimulation: femBundle.onSelectSimulation,
            onPrepareSave: () => {
                handlePrepareSave()
                femBundle.onPrepareSave?.()
            },
            onVersionSaved: femBundle.onVersionSaved,
            onDisposeOverlay: femBundle.onDisposeOverlay
        }
    }, [activeTierTab, editorState.model, femSimulation, getUvrForBridge, highlightedIds, modelSimulations, previewConfigId])

    return <ProductVersionEditorView slotProvider={slotProvider} onModelStateChange={handleModelStateChange}/>
}
