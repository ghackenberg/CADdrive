import * as React from 'react'
import { NavLink } from 'react-router-dom'

import { Group, Object3D } from 'three'

import {
    addUvrFeatureNode,
    assignPartModuleToFeature,
    canonicalizeUvrId,
    createFpvDroneUvrDocument,
    createUvrPartModule,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    deriveUvrVariant,
    isEditableModelObject,
    parseUvrModel,
    removeUvrConfiguration,
    removeUvrGlobalConstraint,
    updateUvrFeatureConstraints,
    upsertUvrConfiguration,
    upsertUvrGlobalConstraint,
    UvrFeatureNature,
    UvrFeaturePresence,
    UvrGroupLogic,
    UvrLocalConstraint,
    UvrLocalConstraintType,
    UvrModel,
    validateBooleanExpression,
    validateUvrSelection
} from 'productboard-ldraw'

import { serializeCustomLDrawGroup } from '../../functions/editor'
import { getObjectMaterialCode } from '../../loaders/ldraw'
import {
    AddIcon,
    CheckIcon,
    ConflictIcon,
    DeleteIcon,
    HideIcon,
    PartIcon,
    ShowIcon,
    VariantsIcon
} from '../icons/EditorIcons'
import type { EditorSlotBridge } from '../views/ProductVersionEditor'

export type UvrTierTab = 'configs' | 'features' | 'parts'

export interface UvrEditorPanelProps {
    bridge: EditorSlotBridge
    uvrModel: UvrModel
    activeTierTab: UvrTierTab
    onTierTabChange: (tab: UvrTierTab) => void
    previewConfigId: string | null
    onPreviewConfigChange: (configId: string | null) => void
    highlightedIds: string[]
    onHighlightIdsChange: (ids: string[]) => void
}

function roleBadgeLabel(presence: UvrFeaturePresence, nature: UvrFeatureNature, groupLogic: UvrGroupLogic): string {
    const p = presence === 'mandatory' ? 'M' : presence === 'optional' ? 'O' : ''
    const n = nature === 'abstract' ? 'A' : 'C'
    const g = groupLogic !== 'none' ? `·${groupLogic.toUpperCase()}` : ''
    return `${p}${n}${g}`
}

export function collectUvrSubmodelPaths(root: Group | undefined, canonicalTargetIds: string[]): string[] {
    if (!root || canonicalTargetIds.length === 0) {
        return []
    }
    const targetSet = new Set(canonicalTargetIds.map(id => canonicalizeUvrId(id)))
    const paths: string[] = []

    const visit = (node: Object3D, path: string) => {
        if (node.userData?.['isSubmodel']) {
            const subName = String(node.userData['submodel'] || node.name || '')
            if (targetSet.has(canonicalizeUvrId(subName))) {
                paths.push(path)
                return
            }
        }
        for (let idx = 0; idx < node.children.length; idx++) {
            visit(node.children[idx], `${path}-${idx}`)
        }
    }

    visit(root, '0')
    return paths
}

export const UvrEditorPanel: React.FC<UvrEditorPanelProps> = ({
    bridge,
    uvrModel,
    activeTierTab,
    onTierTabChange,
    previewConfigId,
    onPreviewConfigChange,
    highlightedIds,
    onHighlightIdsChange
}) => {
    const [selectedFeatureId, setSelectedFeatureId] = React.useState<string>()
    const [statusNote, setStatusNote] = React.useState<string>()

    // Tier 1: New config builder
    const [showNewConfig, setShowNewConfig] = React.useState(false)
    const [newConfigName, setNewConfigName] = React.useState('')
    const [newConfigFeatures, setNewConfigFeatures] = React.useState<string[]>([])

    // Tier 2: New feature builder + local/global constraint forms
    const [showNewFeature, setShowNewFeature] = React.useState(false)
    const [newFeatDesc, setNewFeatDesc] = React.useState('')
    const [newFeatPresence, setNewFeatPresence] = React.useState<UvrFeaturePresence>('optional')
    const [newFeatNature, setNewFeatNature] = React.useState<UvrFeatureNature>('concrete')
    const [newFeatLogic, setNewFeatLogic] = React.useState<UvrGroupLogic>('none')
    const [newFeatParent, setNewFeatParent] = React.useState<string>('')
    const [newCstType, setNewCstType] = React.useState<UvrLocalConstraintType>('REQ')
    const [newCstTarget, setNewCstTarget] = React.useState<string>('')
    const [assignPartChoice, setAssignPartChoice] = React.useState<string>('')

    const [showNewGlobal, setShowNewGlobal] = React.useState(false)
    const [globalName, setGlobalName] = React.useState('')
    const [globalExpr, setGlobalExpr] = React.useState('')

    // Tier 3: New part module builder
    const [showNewPart, setShowNewPart] = React.useState(false)
    const [newPartName, setNewPartName] = React.useState('')

    const getCurrentDoc = React.useCallback((): CustomLDrawDocument => {
        if (!bridge.model) {
            return uvrModel.document
        }
        const serialized = serializeCustomLDrawGroup(bridge.model)
        return parseUvrModel(serialized).document
    }, [bridge.model, uvrModel.document])

    const applyUvrUpdate = React.useCallback(async (
        nextDoc: CustomLDrawDocument,
        options?: { resetCamera?: boolean; note?: string }
    ) => {
        onPreviewConfigChange(null)
        onHighlightIdsChange([])
        await bridge.applyDocument(nextDoc, { resetCamera: options?.resetCamera, markModified: true })
        if (options?.note) {
            setStatusNote(options.note)
        }
    }, [bridge, onHighlightIdsChange, onPreviewConfigChange])

    const handleLoadFpvDemo = async () => {
        const demoDoc = createFpvDroneUvrDocument()
        await applyUvrUpdate(demoDoc, {
            resetCamera: true,
            note: 'Loaded 150% FPV Drone UVR model (3 variants, 4 XOR groups, 12 modules).'
        })
    }

    const handleInitScaffold = async () => {
        const currentDoc = getCurrentDoc()
        const existingLooseParts = currentDoc.parts.filter(p => !p.submodel)
        let nextDoc: CustomLDrawDocument = {
            version: 2,
            rootName: currentDoc.rootName || 'product_line.ldr',
            parts: currentDoc.parts.filter(p => Boolean(p.submodel)),
            submodels: [...currentDoc.submodels]
        }
        nextDoc = createUvrPartModule(nextDoc, 'base_module', existingLooseParts, false)
        nextDoc = addUvrFeatureNode(nextDoc, {
            desc: 'base',
            presence: 'mandatory',
            nature: 'concrete'
        })
        nextDoc = assignPartModuleToFeature(nextDoc, 'ft_mc_base', 'pt_base_module')
        nextDoc = upsertUvrConfiguration(nextDoc, 'standard', ['ft_mc_base'])
        await applyUvrUpdate(nextDoc, {
            resetCamera: existingLooseParts.length === 0,
            note: existingLooseParts.length > 0
                ? `Wrapped ${existingLooseParts.length} existing part(s) into Tier 3 pt_base_module.`
                : 'Initialized 3-Tier UVR scaffold.'
        })
    }

    // ------------------------------------------------------------------------
    // Empty / Non-UVR Onboarding
    // ------------------------------------------------------------------------

    if (!uvrModel.isUvrModel) {
        return (
            <div className='uvr-editor-panel uvr-onboarding'>
                <div className='uvr-onboarding-hero'>
                    <VariantsIcon/>
                    <h3>Three-Tier UVR Variant Management</h3>
                    <p>
                        Embed Tier 1 configurations (<code>ct_*</code>), Tier 2 feature logic (<code>ft_*</code>),
                        and Tier 3 reusable parts (<code>pt_*</code>) directly in your 150% LDraw model.
                    </p>
                </div>

                <div className='uvr-onboarding-actions'>
                    <button
                        type='button'
                        className='button fill blue uvr-cta-btn'
                        onClick={() => {
                            void handleLoadFpvDemo()
                        }}
                    >
                        <VariantsIcon/>
                        <span>Load FPV Drone 150% Case Study</span>
                    </button>

                    <button
                        type='button'
                        className='button stroke green uvr-cta-btn'
                        onClick={() => {
                            void handleInitScaffold()
                        }}
                    >
                        <AddIcon/>
                        <span>Initialize 3-Tier UVR Scaffold</span>
                    </button>
                </div>

                <p className='uvr-onboarding-hint'>
                    Save as a new version afterwards to enable variant configuration and 100% derivation in the version tree.
                </p>
            </div>
        )
    }

    // ------------------------------------------------------------------------
    // Active UVR State
    // ------------------------------------------------------------------------

    const allFeatures = Object.values(uvrModel.features)
    const concreteSelectableFeatures = allFeatures.filter(f => f.nature === 'concrete' && f.presence !== 'mandatory')
    const abstractGroups = allFeatures.filter(f => f.nature === 'abstract')
    const allPartModules = Object.values(uvrModel.parts)
    const selectedFeature = selectedFeatureId ? uvrModel.features[selectedFeatureId] : undefined

    const toggleHighlight = (id: string) => {
        if (highlightedIds.length === 1 && highlightedIds[0] === id) {
            onHighlightIdsChange([])
        } else {
            onHighlightIdsChange([id])
        }
    }

    const handleCreateConfig = async (event: React.FormEvent) => {
        event.preventDefault()
        if (!newConfigName.trim()) {
            return
        }
        const nextDoc = upsertUvrConfiguration(getCurrentDoc(), newConfigName.trim(), newConfigFeatures)
        await applyUvrUpdate(nextDoc, { note: `Saved Tier-1 configuration ct_${newConfigName.trim()}.` })
        setNewConfigName('')
        setNewConfigFeatures([])
        setShowNewConfig(false)
    }

    const handleDeleteConfig = async (configId: string) => {
        const nextDoc = removeUvrConfiguration(getCurrentDoc(), configId)
        await applyUvrUpdate(nextDoc, { note: `Removed ${configId}.` })
    }

    const handleCreateFeature = async (event: React.FormEvent) => {
        event.preventDefault()
        if (!newFeatDesc.trim()) {
            return
        }
        const nextDoc = addUvrFeatureNode(getCurrentDoc(), {
            desc: newFeatDesc.trim(),
            presence: newFeatPresence,
            nature: newFeatNature,
            groupLogic: newFeatNature === 'abstract' ? newFeatLogic : 'none',
            parentFeatureId: newFeatParent || undefined
        })
        await applyUvrUpdate(nextDoc, { note: `Added Tier-2 feature "${newFeatDesc.trim()}".` })
        setNewFeatDesc('')
        setShowNewFeature(false)
    }

    const handleAddLocalConstraint = async () => {
        if (!selectedFeature || !newCstTarget) {
            return
        }
        const existing = selectedFeature.localConstraints
        const updated: UvrLocalConstraint[] = existing.some(c => c.type === newCstType)
            ? existing.map(c =>
                c.type === newCstType && !c.targets.includes(newCstTarget)
                    ? { ...c, targets: [...c.targets, newCstTarget] }
                    : c
            )
            : [...existing, { type: newCstType, targets: [newCstTarget] }]

        const nextDoc = updateUvrFeatureConstraints(getCurrentDoc(), selectedFeature.id, updated)
        await applyUvrUpdate(nextDoc, { note: `Updated ${newCstType} constraint on ${selectedFeature.id}.` })
        setNewCstTarget('')
    }

    const handleRemoveLocalTarget = async (featureId: string, type: UvrLocalConstraintType, targetId: string) => {
        const feat = uvrModel.features[featureId]
        if (!feat) {
            return
        }
        const nextConstraints = feat.localConstraints
            .map(c => (c.type === type ? { ...c, targets: c.targets.filter(t => t !== targetId) } : c))
            .filter(c => c.targets.length > 0)
        const nextDoc = updateUvrFeatureConstraints(getCurrentDoc(), featureId, nextConstraints)
        await applyUvrUpdate(nextDoc, { note: `Removed ${type}:${targetId} from ${featureId}.` })
    }

    const handleAssignPartModule = async () => {
        if (!selectedFeature || !assignPartChoice) {
            return
        }
        const nextDoc = assignPartModuleToFeature(getCurrentDoc(), selectedFeature.id, assignPartChoice)
        await applyUvrUpdate(nextDoc, { note: `Attached ${assignPartChoice} to ${selectedFeature.label}.` })
        setAssignPartChoice('')
    }

    const handleCreateGlobalConstraint = async (event: React.FormEvent) => {
        event.preventDefault()
        if (!globalName.trim() || !globalExpr.trim()) {
            return
        }
        const check = validateBooleanExpression(globalExpr)
        if (!check.valid) {
            setStatusNote(`Syntax error: ${check.error}`)
            return
        }
        const nextDoc = upsertUvrGlobalConstraint(getCurrentDoc(), globalName.trim(), globalExpr.trim())
        await applyUvrUpdate(nextDoc, { note: `Saved global constraint ft_cst_${globalName.trim()}.` })
        setGlobalName('')
        setGlobalExpr('')
        setShowNewGlobal(false)
    }

    const extractSelectedLeafParts = (): CustomLDrawModelPart[] => {
        const parts: CustomLDrawModelPart[] = []
        for (const obj of bridge.selection.parts) {
            if (!isEditableModelObject(obj) || obj.userData?.['isSubmodel']) {
                continue
            }
            let color = '16'
            try {
                color = getObjectMaterialCode(obj)
            } catch {
                // fallback default color
            }
            const worldPos = obj.position
            const m = obj.matrix
            const e = m.elements
            parts.push({
                id: String(obj.userData?.['id'] || `p-${Math.random().toString(36).slice(2, 8)}`),
                name: obj.name,
                color,
                position: { x: worldPos.x, y: worldPos.y, z: worldPos.z },
                orientation: [
                    e[0], e[4], e[8], 0,
                    e[1], e[5], e[9], 0,
                    e[2], e[6], e[10], 0,
                    0, 0, 0, 1
                ]
            })
        }
        return parts
    }

    const handleCreatePartModule = async (event: React.FormEvent, wrapSelection: boolean) => {
        event.preventDefault()
        if (!newPartName.trim()) {
            return
        }
        const currentDoc = getCurrentDoc()
        let workingDoc = currentDoc
        let wrappedParts: CustomLDrawModelPart[] = []

        if (wrapSelection) {
            wrappedParts = extractSelectedLeafParts()
            const wrappedIds = new Set(wrappedParts.map(p => p.id))
            if (wrappedIds.size > 0) {
                workingDoc = {
                    ...currentDoc,
                    parts: currentDoc.parts.filter(p => !wrappedIds.has(p.id))
                }
            }
        }

        const nextDoc = createUvrPartModule(workingDoc, newPartName.trim(), wrappedParts, true)
        await applyUvrUpdate(nextDoc, {
            note: wrappedParts.length > 0
                ? `Created pt_${newPartName.trim()} from ${wrappedParts.length} selected part(s).`
                : `Created empty Tier-3 module pt_${newPartName.trim()}.`
        })
        setNewPartName('')
        setShowNewPart(false)
    }

    const handleRecolorPartModule = async (moduleId: string) => {
        if (!bridge.selectedMaterial) {
            setStatusNote('Select a material color in the Parts palette first.')
            return
        }
        const nextCode = String(bridge.selectedMaterial.userData?.code ?? '16')
        const currentDoc = getCurrentDoc()
        const canonicalTarget = canonicalizeUvrId(moduleId)
        let changed = 0

        const nextDoc: CustomLDrawDocument = {
            ...currentDoc,
            submodels: currentDoc.submodels.map(sub => {
                if (canonicalizeUvrId(sub.name) !== canonicalTarget) {
                    return sub
                }
                changed++
                return {
                    ...sub,
                    parts: sub.parts.map(p => ({ ...p, color: nextCode }))
                }
            })
        }

        if (changed > 0) {
            await applyUvrUpdate(nextDoc, {
                note: `Propagated color #${nextCode} across all instances of ${moduleId}.`
            })
        }
    }

    const handleAppendSelectedToPartModule = async (moduleId: string) => {
        const selectedParts = extractSelectedLeafParts()
        if (selectedParts.length === 0) {
            setStatusNote('Select one or more root bricks in 3D first.')
            return
        }
        const selectedIds = new Set(selectedParts.map(p => p.id))
        const currentDoc = getCurrentDoc()
        const cleanDoc: CustomLDrawDocument = {
            ...currentDoc,
            parts: currentDoc.parts.filter(p => !selectedIds.has(p.id))
        }
        const nextDoc = createUvrPartModule(cleanDoc, moduleId, selectedParts, false)
        await applyUvrUpdate(nextDoc, {
            note: `Added ${selectedParts.length} brick(s) to ${moduleId} and propagated.`
        })
    }

    const newConfigValidation = validateUvrSelection(uvrModel, newConfigFeatures)
    const globalCheck = globalExpr.trim() ? validateBooleanExpression(globalExpr) : undefined

    const renderFeatureTree = (featureId: string, depth: number): React.ReactNode => {
        const node = uvrModel.features[featureId]
        if (!node) {
            return null
        }
        const isSelected = selectedFeatureId === node.id
        const isHighlighted = highlightedIds.includes(node.id)
        const roleTag = roleBadgeLabel(node.presence, node.nature, node.groupLogic)

        return (
            <div key={node.id} className='uvr-tree-branch'>
                <div
                    className={`uvr-feature-row depth-${Math.min(depth, 3)} ${isSelected ? 'selected' : ''}`}
                    style={{ paddingLeft: `${0.5 + depth * 0.85}rem` }}
                    onClick={() => setSelectedFeatureId(prev => (prev === node.id ? undefined : node.id))}
                >
                    <span className={`uvr-role-tag role-${node.presence}-${node.nature}`}>{roleTag}</span>
                    <span className='uvr-feature-name' title={node.submodelName}>{node.label}</span>
                    {node.partModuleRefs.length > 0 && (
                        <span className='uvr-mini-chip' title='Linked Tier-3 modules'>
                            {node.partModuleRefs.map(r => `${r.count > 1 ? `${r.count}× ` : ''}${r.moduleId}`).join(', ')}
                        </span>
                    )}
                    {node.localConstraints.map((c, idx) => (
                        <span key={`${c.type}-${idx}`} className={`uvr-cst-chip cst-${c.type.toLowerCase()}`}>
                            {c.type}:{c.targets.length}
                        </span>
                    ))}
                    <button
                        type='button'
                        className={`uvr-icon-mini ${isHighlighted ? 'active' : ''}`}
                        title={isHighlighted ? 'Clear 3D highlight' : 'Highlight in 3D'}
                        aria-label={`Highlight ${node.label} in 3D`}
                        onClick={event => {
                            event.stopPropagation()
                            toggleHighlight(node.id)
                        }}
                    >
                        {isHighlighted ? <HideIcon/> : <ShowIcon/>}
                    </button>
                </div>

                {isSelected && (
                    <div className='uvr-feature-detail'>
                        <div className='uvr-detail-line'>
                            <code>{node.id}</code>
                            {node.localConstraints.map(c =>
                                c.targets.map(t => (
                                    <span key={`${c.type}-${t}`} className={`uvr-cst-pill cst-${c.type.toLowerCase()}`}>
                                        <span>{c.type}: {t}</span>
                                        <button
                                            type='button'
                                            title={`Remove ${c.type}: ${t}`}
                                            aria-label={`Remove ${c.type} ${t}`}
                                            onClick={() => {
                                                void handleRemoveLocalTarget(node.id, c.type, t)
                                            }}
                                        >
                                            ×
                                        </button>
                                    </span>
                                ))
                            )}
                        </div>

                        <div className='uvr-detail-controls'>
                            <select
                                value={newCstType}
                                onChange={event => setNewCstType(event.currentTarget.value as UvrLocalConstraintType)}
                                aria-label='Constraint type'
                            >
                                <option value='REQ'>REQ</option>
                                <option value='EXCL'>EXCL</option>
                            </select>
                            <select
                                value={newCstTarget}
                                onChange={event => setNewCstTarget(event.currentTarget.value)}
                                aria-label='Target feature'
                            >
                                <option value=''>+ Rule target...</option>
                                {allFeatures
                                    .filter(f => f.id !== node.id)
                                    .map(f => (
                                        <option key={f.id} value={f.id}>{f.label} ({f.id})</option>
                                    ))}
                            </select>
                            <button
                                type='button'
                                className='button stroke blue uvr-mini-btn'
                                disabled={!newCstTarget}
                                onClick={() => {
                                    void handleAddLocalConstraint()
                                }}
                            >
                                Add
                            </button>
                        </div>

                        {node.nature === 'concrete' && allPartModules.length > 0 && (
                            <div className='uvr-detail-controls'>
                                <select
                                    value={assignPartChoice}
                                    onChange={event => setAssignPartChoice(event.currentTarget.value)}
                                    aria-label='Attach Tier 3 part module'
                                >
                                    <option value=''>+ Attach pt_* module...</option>
                                    {allPartModules.map(mod => (
                                        <option key={mod.id} value={mod.id}>{mod.label} ({mod.id})</option>
                                    ))}
                                </select>
                                <button
                                    type='button'
                                    className='button stroke green uvr-mini-btn'
                                    disabled={!assignPartChoice}
                                    onClick={() => {
                                        void handleAssignPartModule()
                                    }}
                                >
                                    Attach
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {node.childFeatureIds.map(childId => renderFeatureTree(childId, depth + 1))}
            </div>
        )
    }

    return (
        <div className='uvr-editor-panel'>
            <div className='uvr-tier-bar' role='tablist' aria-label='Three-Tier UVR layers'>
                <button
                    type='button'
                    role='tab'
                    aria-selected={activeTierTab === 'configs'}
                    className={`uvr-tier-tab ${activeTierTab === 'configs' ? 'active' : ''}`}
                    onClick={() => onTierTabChange('configs')}
                >
                    <span>1 · Configs</span>
                    <span className='uvr-tier-count'>{uvrModel.configurations.length}</span>
                </button>
                <button
                    type='button'
                    role='tab'
                    aria-selected={activeTierTab === 'features'}
                    className={`uvr-tier-tab ${activeTierTab === 'features' ? 'active' : ''}`}
                    onClick={() => onTierTabChange('features')}
                >
                    <span>2 · Features</span>
                    <span className='uvr-tier-count'>{allFeatures.length}</span>
                </button>
                <button
                    type='button'
                    role='tab'
                    aria-selected={activeTierTab === 'parts'}
                    className={`uvr-tier-tab ${activeTierTab === 'parts' ? 'active' : ''}`}
                    onClick={() => onTierTabChange('parts')}
                >
                    <span>3 · Parts</span>
                    <span className='uvr-tier-count'>{allPartModules.length}</span>
                </button>
            </div>

            {statusNote && (
                <div className='uvr-status-note'>
                    <span>{statusNote}</span>
                    <button type='button' aria-label='Dismiss notice' onClick={() => setStatusNote(undefined)}>×</button>
                </div>
            )}

            {/* TIER 1: CONFIGURATIONS (ct_*) */}
            {activeTierTab === 'configs' && (
                <div className='uvr-tier-body'>
                    <div className='uvr-section-head'>
                        <span>Tier 1 · Product Map (<code>ct_*</code>)</span>
                        <div className='uvr-head-actions'>
                            {bridge.versionId !== 'new' && (
                                <NavLink
                                    to={`/products/${bridge.productId}/versions/${bridge.versionId}/variants`}
                                    className='button stroke blue uvr-mini-btn'
                                    title='Open dedicated Configurator & 100% Derivation Workbench'
                                >
                                    Configurator
                                </NavLink>
                            )}
                            <button
                                type='button'
                                className='button fill green uvr-mini-btn'
                                onClick={() => setShowNewConfig(prev => !prev)}
                            >
                                <AddIcon/>
                                <span>New</span>
                            </button>
                        </div>
                    </div>

                    {showNewConfig && (
                        <form className='uvr-inline-form' onSubmit={event => {
                            void handleCreateConfig(event)
                        }}>
                            <input
                                type='text'
                                placeholder='Variant name (e.g. racing)'
                                value={newConfigName}
                                required={true}
                                onChange={event => setNewConfigName(event.currentTarget.value)}
                            />
                            <div className='uvr-feature-checklist'>
                                {concreteSelectableFeatures.map(feat => {
                                    const checked = newConfigFeatures.includes(feat.id)
                                    return (
                                        <label key={feat.id} className={`uvr-check-chip ${checked ? 'checked' : ''}`}>
                                            <input
                                                type='checkbox'
                                                checked={checked}
                                                onChange={() => {
                                                    setNewConfigFeatures(prev =>
                                                        prev.includes(feat.id)
                                                            ? prev.filter(id => id !== feat.id)
                                                            : [...prev, feat.id]
                                                    )
                                                }}
                                            />
                                            <span>{feat.label}</span>
                                        </label>
                                    )
                                })}
                            </div>
                            <div className={`uvr-inline-validation ${newConfigValidation.valid ? 'valid' : 'invalid'}`}>
                                {newConfigValidation.valid ? (
                                    <>
                                        <CheckIcon/>
                                        <span>Valid configuration</span>
                                    </>
                                ) : (
                                    <>
                                        <ConflictIcon/>
                                        <span>{newConfigValidation.violations[0]?.message}</span>
                                    </>
                                )}
                            </div>
                            <div className='uvr-form-actions'>
                                <button type='submit' className='button fill green uvr-mini-btn' disabled={!newConfigName.trim()}>
                                    Create ct_*
                                </button>
                                <button type='button' className='button stroke gray uvr-mini-btn' onClick={() => setShowNewConfig(false)}>
                                    Cancel
                                </button>
                            </div>
                        </form>
                    )}

                    {uvrModel.configurations.length === 0 ? (
                        <div className='editor-empty-state'>No Tier-1 configurations defined yet.</div>
                    ) : (
                        <div className='uvr-card-list'>
                            {uvrModel.configurations.map(cfg => {
                                const validation = validateUvrSelection(uvrModel, cfg.id)
                                const isPreviewing = previewConfigId === cfg.id
                                const derivedCount = deriveUvrVariant(uvrModel, cfg.id, { allowInvalid: true }).validation.bom.length
                                return (
                                    <div key={cfg.id} className={`uvr-card ${isPreviewing ? 'previewing' : ''} ${validation.valid ? '' : 'invalid'}`}>
                                        <div className='uvr-card-top'>
                                            <div className='uvr-card-title'>
                                                <strong>{cfg.name}</strong>
                                                <span className={`uvr-valid-pill ${validation.valid ? 'valid' : 'invalid'}`}>
                                                    {validation.valid ? 'Valid' : 'Invalid'}
                                                </span>
                                            </div>
                                            <div className='uvr-card-actions'>
                                                <button
                                                    type='button'
                                                    className={`uvr-icon-mini ${isPreviewing ? 'active' : ''}`}
                                                    title={isPreviewing ? 'Show full 150% model' : 'Preview 100% variant in 3D'}
                                                    aria-label={`Preview ${cfg.name}`}
                                                    onClick={() => onPreviewConfigChange(isPreviewing ? null : cfg.id)}
                                                >
                                                    {isPreviewing ? <HideIcon/> : <ShowIcon/>}
                                                </button>
                                                <button
                                                    type='button'
                                                    className='uvr-icon-mini danger'
                                                    title={`Delete ${cfg.id}`}
                                                    aria-label={`Delete ${cfg.id}`}
                                                    onClick={() => {
                                                        void handleDeleteConfig(cfg.id)
                                                    }}
                                                >
                                                    <DeleteIcon/>
                                                </button>
                                            </div>
                                        </div>
                                        <div className='uvr-card-meta'>
                                            <span>{cfg.requiredFeatures.length} selected feature(s)</span>
                                            <span>{derivedCount} Tier-3 module(s)</span>
                                        </div>
                                        {!validation.valid && (
                                            <div className='uvr-card-error'>
                                                <ConflictIcon/>
                                                <span>{validation.violations[0]?.message}</span>
                                            </div>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* TIER 2: FEATURES & CONSTRAINTS (ft_* + ft_cst_*) */}
            {activeTierTab === 'features' && (
                <div className='uvr-tier-body'>
                    <div className='uvr-section-head'>
                        <span>Tier 2 · Feature Tree (<code>ft_*</code>)</span>
                        <button
                            type='button'
                            className='button fill green uvr-mini-btn'
                            onClick={() => setShowNewFeature(prev => !prev)}
                        >
                            <AddIcon/>
                            <span>Feature</span>
                        </button>
                    </div>

                    {showNewFeature && (
                        <form className='uvr-inline-form' onSubmit={event => {
                            void handleCreateFeature(event)
                        }}>
                            <input
                                type='text'
                                placeholder='Feature name (e.g. camera_hd)'
                                value={newFeatDesc}
                                required={true}
                                onChange={event => setNewFeatDesc(event.currentTarget.value)}
                            />
                            <div className='uvr-form-row'>
                                <select value={newFeatPresence} onChange={e => setNewFeatPresence(e.currentTarget.value as UvrFeaturePresence)} aria-label='Presence'>
                                    <option value='mandatory'>Mandatory (m)</option>
                                    <option value='optional'>Optional (o)</option>
                                    <option value='derived'>Group Child</option>
                                </select>
                                <select value={newFeatNature} onChange={e => setNewFeatNature(e.currentTarget.value as UvrFeatureNature)} aria-label='Nature'>
                                    <option value='concrete'>Concrete (c)</option>
                                    <option value='abstract'>Abstract (a)</option>
                                </select>
                                {newFeatNature === 'abstract' && (
                                    <select value={newFeatLogic} onChange={e => setNewFeatLogic(e.currentTarget.value as UvrGroupLogic)} aria-label='Group logic'>
                                        <option value='xor'>XOR [1..1]</option>
                                        <option value='or'>OR [1..n]</option>
                                        <option value='none'>Group</option>
                                    </select>
                                )}
                            </div>
                            {abstractGroups.length > 0 && (
                                <select value={newFeatParent} onChange={e => setNewFeatParent(e.currentTarget.value)} aria-label='Parent feature'>
                                    <option value=''>Root feature</option>
                                    {abstractGroups.map(g => (
                                        <option key={g.id} value={g.id}>Parent: {g.label}</option>
                                    ))}
                                </select>
                            )}
                            <div className='uvr-form-actions'>
                                <button type='submit' className='button fill green uvr-mini-btn' disabled={!newFeatDesc.trim()}>
                                    Add ft_*
                                </button>
                                <button type='button' className='button stroke gray uvr-mini-btn' onClick={() => setShowNewFeature(false)}>
                                    Cancel
                                </button>
                            </div>
                        </form>
                    )}

                    <div className='uvr-tree-list'>
                        {uvrModel.rootFeatureIds.length > 0 ? (
                            uvrModel.rootFeatureIds.map(rootId => renderFeatureTree(rootId, 0))
                        ) : (
                            <div className='editor-empty-state'>No Tier-2 features defined yet.</div>
                        )}
                    </div>

                    <div className='uvr-section-head uvr-subsection'>
                        <span>Global Constraints (<code>ft_cst_*</code>)</span>
                        <button
                            type='button'
                            className='button stroke blue uvr-mini-btn'
                            onClick={() => setShowNewGlobal(prev => !prev)}
                        >
                            <AddIcon/>
                            <span>Rule</span>
                        </button>
                    </div>

                    {showNewGlobal && (
                        <form className='uvr-inline-form' onSubmit={event => {
                            void handleCreateGlobalConstraint(event)
                        }}>
                            <input
                                type='text'
                                placeholder='Rule name (e.g. thermal)'
                                value={globalName}
                                required={true}
                                onChange={event => setGlobalName(event.currentTarget.value)}
                            />
                            <input
                                type='text'
                                placeholder='Expr: ft_c_a -> ft_c_b  (! & | ->)'
                                value={globalExpr}
                                required={true}
                                onChange={event => setGlobalExpr(event.currentTarget.value)}
                            />
                            {globalCheck && !globalCheck.valid && (
                                <div className='uvr-inline-validation invalid'>
                                    <ConflictIcon/>
                                    <span>{globalCheck.error}</span>
                                </div>
                            )}
                            <div className='uvr-form-actions'>
                                <button type='submit' className='button fill blue uvr-mini-btn' disabled={!globalName.trim() || !globalCheck?.valid}>
                                    Save Rule
                                </button>
                                <button type='button' className='button stroke gray uvr-mini-btn' onClick={() => setShowNewGlobal(false)}>
                                    Cancel
                                </button>
                            </div>
                        </form>
                    )}

                    <div className='uvr-card-list'>
                        {uvrModel.globalConstraints.map(cst => (
                            <div key={cst.id} className='uvr-global-row'>
                                <div className='uvr-global-info'>
                                    <strong>{cst.name}</strong>
                                    <code>{cst.expression}</code>
                                </div>
                                <button
                                    type='button'
                                    className='uvr-icon-mini danger'
                                    title={`Delete ${cst.id}`}
                                    aria-label={`Delete ${cst.id}`}
                                    onClick={() => {
                                        void applyUvrUpdate(removeUvrGlobalConstraint(getCurrentDoc(), cst.id), { note: `Removed ${cst.id}.` })
                                    }}
                                >
                                    <DeleteIcon/>
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* TIER 3: PART MODULES / BAUKASTEN (pt_*) */}
            {activeTierTab === 'parts' && (
                <div className='uvr-tier-body'>
                    <div className='uvr-section-head'>
                        <span>Tier 3 · Baukasten (<code>pt_*</code>)</span>
                        <button
                            type='button'
                            className='button fill green uvr-mini-btn'
                            onClick={() => setShowNewPart(prev => !prev)}
                        >
                            <AddIcon/>
                            <span>Module</span>
                        </button>
                    </div>

                    {showNewPart && (
                        <form className='uvr-inline-form' onSubmit={event => {
                            void handleCreatePartModule(event, bridge.selection.parts.length > 0)
                        }}>
                            <input
                                type='text'
                                placeholder='Module name (e.g. motor_2207)'
                                value={newPartName}
                                required={true}
                                onChange={event => setNewPartName(event.currentTarget.value)}
                            />
                            <div className='uvr-form-actions'>
                                <button type='submit' className='button fill green uvr-mini-btn' disabled={!newPartName.trim()}>
                                    {bridge.selection.parts.length > 0
                                        ? `Wrap ${bridge.selection.parts.length} Selected`
                                        : 'Create Empty pt_*'}
                                </button>
                                <button type='button' className='button stroke gray uvr-mini-btn' onClick={() => setShowNewPart(false)}>
                                    Cancel
                                </button>
                            </div>
                        </form>
                    )}

                    {allPartModules.length === 0 ? (
                        <div className='editor-empty-state'>No logic-free Tier-3 modules yet.</div>
                    ) : (
                        <div className='uvr-card-list'>
                            {allPartModules.map(mod => {
                                const isHighlighted = highlightedIds.includes(mod.id)
                                return (
                                    <div key={mod.id} className='uvr-card'>
                                        <div className='uvr-card-top'>
                                            <div className='uvr-card-title'>
                                                <PartIcon/>
                                                <strong>{mod.label}</strong>
                                            </div>
                                            <div className='uvr-card-actions'>
                                                <button
                                                    type='button'
                                                    className={`uvr-icon-mini ${isHighlighted ? 'active' : ''}`}
                                                    title='Highlight all instances in 3D'
                                                    aria-label={`Highlight ${mod.id}`}
                                                    onClick={() => toggleHighlight(mod.id)}
                                                >
                                                    {isHighlighted ? <HideIcon/> : <ShowIcon/>}
                                                </button>
                                            </div>
                                        </div>
                                        <div className='uvr-card-meta'>
                                            <code>{mod.id}</code>
                                            <span>{mod.leafPartCount} brick(s)</span>
                                            <span>Used by {mod.usedByFeatures.length} feature(s) · {mod.instanceCount}×</span>
                                        </div>
                                        <div className='uvr-part-actions'>
                                            <button
                                                type='button'
                                                className='button stroke blue uvr-mini-btn'
                                                title='Propagate active palette color to every instance of this module'
                                                onClick={() => {
                                                    void handleRecolorPartModule(mod.id)
                                                }}
                                            >
                                                Tint with Active Color
                                            </button>
                                            {bridge.selection.parts.length > 0 && (
                                                <button
                                                    type='button'
                                                    className='button stroke green uvr-mini-btn'
                                                    onClick={() => {
                                                        void handleAppendSelectedToPartModule(mod.id)
                                                    }}
                                                >
                                                    + Add Selected
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
