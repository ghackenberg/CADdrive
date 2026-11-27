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
import { useFemSimulation } from '../../hooks/useFemSimulation'
import { buildFemEditorSlotBundle } from '../editor/SimulationPanel'
import { VariantsIcon } from '../icons/EditorIcons'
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

function findSelectionTierTag(selectionPart: Object3D | undefined): { tierLabel: string; id: string } | null {
    let cur: Object3D | null | undefined = selectionPart
    while (cur) {
        if (cur.userData?.['isSubmodel']) {
            const subName = String(cur.userData['submodel'] || cur.name || '')
            const id = canonicalizeUvrId(subName)
            if (id.startsWith('pt_')) {
                return { tierLabel: 'Tier 3', id }
            }
            if (id.startsWith('ft_')) {
                return { tierLabel: 'Tier 2', id }
            }
            if (id.startsWith('ct_')) {
                return { tierLabel: 'Tier 1', id }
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

        const highlightedPaths = collectUvrSubmodelPaths(bridge.model, highlightedIds)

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

        const femBundle = buildFemEditorSlotBundle(bridge, femSimulation)

        const extraToolbarActions = (
            <>
                {femBundle.extraToolbarActions}
                {uvrModel.isUvrModel ? (
                    <div className='uvr-toolbar-switch'>
                        <VariantsIcon/>
                        <select
                            aria-label='UVR 3D viewport mode'
                            value={previewConfigId || ''}
                            onChange={event => handlePreviewChange(event.currentTarget.value || null)}
                        >
                            <option value=''>150% Master</option>
                            {uvrModel.configurations.map(cfg => (
                                <option key={cfg.id} value={cfg.id}>100%: {cfg.name}</option>
                            ))}
                        </select>
                        {previewConfigId && (
                            <button
                                type='button'
                                className='button stroke blue uvr-mini-btn'
                                onClick={() => handlePreviewChange(null)}
                            >
                                150%
                            </button>
                        )}
                    </div>
                ) : (
                    <button
                        type='button'
                        className='button fill white editor-icon-btn'
                        title='Open Three-Tier UVR Variant Management'
                        onClick={() => bridge.openInspectorTab('variants')}
                    >
                        <VariantsIcon/>
                        <span className='editor-btn-label'>UVR</span>
                    </button>
                )}
            </>
        )

        const tierInfo = findSelectionTierTag(bridge.selection.part)
        const uvrSelectionActions = tierInfo ? (
            <span className='uvr-selection-tier' title={`${tierInfo.tierLabel}: ${tierInfo.id}`}>
                {tierInfo.tierLabel}: {tierInfo.id}
            </span>
        ) : bridge.selection.parts.length > 0 ? (
            <button
                type='button'
                className='button stroke blue uvr-selection-wrap-btn'
                title='Wrap selected parts into a Tier-3 pt_* module'
                onClick={() => {
                    setActiveTierTab('parts')
                    bridge.openInspectorTab('variants')
                }}
            >
                <VariantsIcon/>
                <span>Wrap pt_*</span>
            </button>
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
            onPrepareSave: () => {
                handlePrepareSave()
                femBundle.onPrepareSave?.()
            },
            onDisposeOverlay: femBundle.onDisposeOverlay
        }
    }, [activeTierTab, femSimulation, getUvrForBridge, highlightedIds, previewConfigId])

    return <ProductVersionEditorView slotProvider={slotProvider} onModelStateChange={handleModelStateChange}/>
}
