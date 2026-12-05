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
import { buildFemEditorSlotBundle } from '../editor/SimulationPanel'
import { PartIcon, VariantsIcon } from '../icons/EditorIcons'
import { ToolbarButton, ToolbarGroup, ToolbarSelect, ToolbarSeparator } from '../toolbar/Toolbar'
import { EditorSlotBridge, EditorSlotBundle, ProductVersionEditorView } from '../views/ProductVersionEditor'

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
    const [editorState, setEditorState] = React.useState<{ model: Group | undefined; modelRevision: number }>({
        model: undefined,
        modelRevision: 0
    })

    const handleModelStateChange = React.useCallback((next: { model: Group | undefined; revision: number; modelRevision: number }) => {
        setEditorState(prev => (
            prev.model === next.model && prev.modelRevision === next.modelRevision
                ? prev
                : { model: next.model, modelRevision: next.modelRevision }
        ))
    }, [])

    const femSimulation = useFemSimulation({
        model: editorState.model,
        revision: editorState.modelRevision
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

        const femBundle = buildFemEditorSlotBundle(bridge, femSimulation)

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

        const isVariantsOpen = bridge.activeInspectorTab === 'variants'
        const isSimOpen = bridge.activeInspectorTab === 'simulation'
        const isBuildMode = !isVariantsOpen && !isSimOpen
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

        const extraToolbarActions = (
            <>
                <ToolbarGroup label='Workspace modes' className='editor-mode-switcher'>
                    <ToolbarButton
                        label='Build'
                        icon={<PartIcon/>}
                        active={isBuildMode}
                        activeTone='compare'
                        pressed={isBuildMode}
                        title='Build bricks in 3D'
                        ariaLabel='Build'
                        onClick={() => bridge.closeInspector()}
                    />
                    <ToolbarButton
                        label='Variants'
                        icon={<VariantsIcon/>}
                        active={isVariantsOpen}
                        activeTone='compare'
                        pressed={isVariantsOpen}
                        title='Mix & Match Variants'
                        ariaLabel='Variants'
                        onClick={() => bridge.toggleInspectorTab('variants')}
                    />
                    {femBundle.extraToolbarActions}
                </ToolbarGroup>
                {uvrModel.isUvrModel && (
                    <>
                        <ToolbarSeparator/>
                        <ToolbarGroup label='Design variant preview' className='uvr-toolbar-switch'>
                            <VariantsIcon/>
                            <ToolbarSelect
                                ariaLabel='Design variant preview'
                                value={previewConfigId || ''}
                                onChange={event => handlePreviewChange(event.currentTarget.value || null)}
                            >
                                <option value=''>Full Kit (All Parts)</option>
                                {uvrModel.configurations.map(cfg => (
                                    <option key={cfg.id} value={cfg.id}>
                                        {humanizeUvrIdentifier(cfg.name)}
                                    </option>
                                ))}
                            </ToolbarSelect>
                            {previewConfigId && (
                                <ToolbarButton
                                    label='Show All'
                                    variant='subtle'
                                    onClick={() => handlePreviewChange(null)}
                                />
                            )}
                        </ToolbarGroup>
                    </>
                )}
            </>
        )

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
            extraToolbarActions,
            extraSelectionActions,
            highlightedPaths,
            stageStatusPill,
            onPrepareSave: () => {
                handlePrepareSave()
                femBundle.onPrepareSave?.()
            },
            onDisposeOverlay: femBundle.onDisposeOverlay
        }
    }, [activeTierTab, femSimulation, getUvrForBridge, highlightedIds, previewConfigId])

    return <ProductVersionEditorView slotProvider={slotProvider} onModelStateChange={handleModelStateChange}/>
}
