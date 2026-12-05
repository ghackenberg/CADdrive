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
import {
    humanizeGlobalConstraintExpr,
    humanizeUvrIdentifier,
    humanizeUvrPresence,
    humanizeUvrViolation
} from '../../functions/plainLabels'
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
import { SignatureTabItem, SignatureTabPanel, SignatureTabs } from '../tabs/SignatureTabs'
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

function getFriendlyRoleChip(presence: UvrFeaturePresence, groupLogic: UvrGroupLogic): { text: string; helper: string; tone: 'blue' | 'purple' | 'gray' } {
    const info = humanizeUvrPresence(presence, groupLogic)
    if (groupLogic === 'xor') {
        return { text: 'Pick 1', helper: info.helper, tone: info.tone }
    }
    if (groupLogic === 'or') {
        return { text: 'Pick 1+', helper: info.helper, tone: info.tone }
    }
    if (presence === 'mandatory') {
        return { text: 'Always', helper: info.helper, tone: info.tone }
    }
    return { text: 'Optional', helper: info.helper, tone: info.tone }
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
    const [ruleSourceId, setRuleSourceId] = React.useState('')
    const [ruleRelation, setRuleRelation] = React.useState<'needs' | 'excludes'>('needs')
    const [ruleTargetId, setRuleTargetId] = React.useState('')
    const [showAdvancedGlobal, setShowAdvancedGlobal] = React.useState(false)
    const [globalExpr, setGlobalExpr] = React.useState('')

    // Tier 3: New part module builder
    const [showNewPart, setShowNewPart] = React.useState(false)
    const [newPartName, setNewPartName] = React.useState('')

    const featureById = React.useMemo(
        () => new Map(Object.entries(uvrModel.features)),
        [uvrModel.features]
    )

    const allFeatures = React.useMemo(() => Object.values(uvrModel.features), [uvrModel.features])
    const allPartModules = React.useMemo(() => Object.values(uvrModel.parts), [uvrModel.parts])
    const tierTabItems = React.useMemo<SignatureTabItem[]>(() => [
        {
            id: 'configs',
            label: '1 · Ready Designs',
            badge: uvrModel.configurations.length,
            badgeClassName: 'uvr-tier-count'
        },
        {
            id: 'features',
            label: '2 · Part Choices',
            badge: allFeatures.length,
            badgeClassName: 'uvr-tier-count'
        },
        {
            id: 'parts',
            label: '3 · Brick Groups',
            badge: allPartModules.length,
            badgeClassName: 'uvr-tier-count'
        }
    ], [uvrModel.configurations.length, allFeatures.length, allPartModules.length])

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
            note: 'Loaded FPV Drone Kit (3 ready designs, 4 choice groups, 12 brick groups).'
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
                ? `Turned ${existingLooseParts.length} brick(s) into a reusable Base Brick Group.`
                : 'Created a Mix & Match starter kit.'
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
                    <h3>Mix &amp; Match Variants</h3>
                    <p>
                        Build one reusable kit and let makers swap parts—like different drone cameras, arms, or landing legs.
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
                        <span>Try FPV Drone Kit</span>
                    </button>

                    <button
                        type='button'
                        className='button stroke green uvr-cta-btn'
                        onClick={() => {
                            void handleInitScaffold()
                        }}
                    >
                        <AddIcon/>
                        <span>Turn Current Build into Kit</span>
                    </button>
                </div>

                <p className='uvr-onboarding-hint'>
                    Save a snapshot afterwards so everyone can pick and preview designs in the Variants studio.
                </p>
            </div>
        )
    }

    // ------------------------------------------------------------------------
    // Active UVR State
    // ------------------------------------------------------------------------

    const concreteSelectableFeatures = allFeatures.filter(f => f.nature === 'concrete' && f.presence !== 'mandatory')
    const abstractGroups = allFeatures.filter(f => f.nature === 'abstract')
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
        await applyUvrUpdate(nextDoc, { note: `Saved design "${humanizeUvrIdentifier(newConfigName.trim())}".` })
        setNewConfigName('')
        setNewConfigFeatures([])
        setShowNewConfig(false)
    }

    const handleDeleteConfig = async (configId: string) => {
        const nextDoc = removeUvrConfiguration(getCurrentDoc(), configId)
        await applyUvrUpdate(nextDoc, { note: `Removed design "${humanizeUvrIdentifier(configId)}".` })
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
        await applyUvrUpdate(nextDoc, { note: `Added part choice "${humanizeUvrIdentifier(newFeatDesc.trim())}".` })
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
        await applyUvrUpdate(nextDoc, { note: `Updated rule on "${humanizeUvrIdentifier(selectedFeature.label)}".` })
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
        await applyUvrUpdate(nextDoc, { note: `Removed rule from "${humanizeUvrIdentifier(feat.label)}".` })
    }

    const handleAssignPartModule = async () => {
        if (!selectedFeature || !assignPartChoice) {
            return
        }
        const nextDoc = assignPartModuleToFeature(getCurrentDoc(), selectedFeature.id, assignPartChoice)
        await applyUvrUpdate(nextDoc, {
            note: `Attached "${humanizeUvrIdentifier(assignPartChoice)}" to "${humanizeUvrIdentifier(selectedFeature.label)}".`
        })
        setAssignPartChoice('')
    }

    const effectiveGlobalExpr = showAdvancedGlobal
        ? globalExpr.trim()
        : (ruleSourceId && ruleTargetId ? `${ruleSourceId} -> ${ruleRelation === 'excludes' ? '!' : ''}${ruleTargetId}` : '')

    const handleCreateGlobalConstraint = async (event: React.FormEvent) => {
        event.preventDefault()
        if (!globalName.trim() || !effectiveGlobalExpr) {
            return
        }
        const check = validateBooleanExpression(effectiveGlobalExpr)
        if (!check.valid) {
            setStatusNote(`Could not save rule: ${check.error}`)
            return
        }
        const nextDoc = upsertUvrGlobalConstraint(getCurrentDoc(), globalName.trim(), effectiveGlobalExpr)
        await applyUvrUpdate(nextDoc, { note: `Saved rule "${humanizeUvrIdentifier(globalName.trim())}".` })
        setGlobalName('')
        setRuleSourceId('')
        setRuleTargetId('')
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
        const friendlyGroup = humanizeUvrIdentifier(newPartName.trim())
        await applyUvrUpdate(nextDoc, {
            note: wrappedParts.length > 0
                ? `Created Brick Group "${friendlyGroup}" from ${wrappedParts.length} brick(s).`
                : `Created empty Brick Group "${friendlyGroup}".`
        })
        setNewPartName('')
        setShowNewPart(false)
    }

    const handleRecolorPartModule = async (moduleId: string) => {
        if (!bridge.selectedMaterial) {
            setStatusNote('Pick a color in the Bricks palette first.')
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
                note: `Updated color across every "${humanizeUvrIdentifier(moduleId)}" brick group.`
            })
        }
    }

    const handleAppendSelectedToPartModule = async (moduleId: string) => {
        const selectedParts = extractSelectedLeafParts()
        if (selectedParts.length === 0) {
            setStatusNote('Select one or more loose bricks in 3D first.')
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
            note: `Added ${selectedParts.length} brick(s) to "${humanizeUvrIdentifier(moduleId)}".`
        })
    }

    const newConfigValidation = validateUvrSelection(uvrModel, newConfigFeatures)
    const globalCheck = effectiveGlobalExpr ? validateBooleanExpression(effectiveGlobalExpr) : undefined

    const renderFeatureTree = (featureId: string, depth: number): React.ReactNode => {
        const node = uvrModel.features[featureId]
        if (!node) {
            return null
        }
        const isSelected = selectedFeatureId === node.id
        const isHighlighted = highlightedIds.includes(node.id)
        const roleChip = getFriendlyRoleChip(node.presence, node.groupLogic)
        const friendlyName = humanizeUvrIdentifier(node.label || node.id)

        return (
            <div key={node.id} className='uvr-tree-branch'>
                <div
                    className={`uvr-feature-row depth-${Math.min(depth, 3)} ${isSelected ? 'selected' : ''}`}
                    style={{ '--uvr-depth': depth } as React.CSSProperties}
                    role='button'
                    tabIndex={0}
                    aria-expanded={isSelected}
                    onClick={() => setSelectedFeatureId(prev => (prev === node.id ? undefined : node.id))}
                    onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            setSelectedFeatureId(prev => (prev === node.id ? undefined : node.id))
                        }
                    }}
                >
                    <span className={`uvr-role-tag role-${node.presence}-${node.nature}`} title={roleChip.helper}>
                        {roleChip.text}
                    </span>
                    <span className='uvr-feature-name' title={friendlyName}>{friendlyName}</span>
                    {node.partModuleRefs.length > 0 && (
                        <span className='uvr-mini-chip' title='Linked brick groups'>
                            {node.partModuleRefs.map(r => `${r.count > 1 ? `${r.count}× ` : ''}${humanizeUvrIdentifier(r.moduleId)}`).join(', ')}
                        </span>
                    )}
                    {node.localConstraints.map((c, idx) => (
                        <span key={`${c.type}-${idx}`} className={`uvr-cst-chip cst-${c.type.toLowerCase()}`}>
                            {c.type === 'REQ' ? `Needs ${c.targets.length}` : `Not w/ ${c.targets.length}`}
                        </span>
                    ))}
                    <button
                        type='button'
                        className={`uvr-icon-mini ${isHighlighted ? 'active' : ''}`}
                        title={isHighlighted ? 'Clear 3D highlight' : 'Highlight in 3D'}
                        aria-label={`Highlight ${friendlyName} in 3D`}
                        onKeyDown={event => event.stopPropagation()}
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
                            <span className='uvr-detail-helper'>{roleChip.helper}</span>
                            {node.localConstraints.map(c =>
                                c.targets.map(t => {
                                    const targetNode = uvrModel.features[t]
                                    const targetLabel = humanizeUvrIdentifier(targetNode?.label || t)
                                    const ruleLabel = c.type === 'REQ' ? 'Needs' : "Can't mix with"
                                    return (
                                        <span key={`${c.type}-${t}`} className={`uvr-cst-pill cst-${c.type.toLowerCase()}`}>
                                            <span>{ruleLabel}: {targetLabel}</span>
                                            <button
                                                type='button'
                                                title={`Remove rule with ${targetLabel}`}
                                                aria-label={`Remove rule with ${targetLabel}`}
                                                onClick={() => {
                                                    void handleRemoveLocalTarget(node.id, c.type, t)
                                                }}
                                            >
                                                ×
                                            </button>
                                        </span>
                                    )
                                })
                            )}
                        </div>

                        <div className='uvr-detail-controls'>
                            <select
                                value={newCstType}
                                onChange={event => setNewCstType(event.currentTarget.value as UvrLocalConstraintType)}
                                aria-label='Rule type'
                            >
                                <option value='REQ'>Needs</option>
                                <option value='EXCL'>Can&apos;t mix with</option>
                            </select>
                            <select
                                value={newCstTarget}
                                onChange={event => setNewCstTarget(event.currentTarget.value)}
                                aria-label='Target part choice'
                            >
                                <option value=''>+ Pick choice...</option>
                                {allFeatures
                                    .filter(f => f.id !== node.id)
                                    .map(f => (
                                        <option key={f.id} value={f.id}>{humanizeUvrIdentifier(f.label || f.id)}</option>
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
                                    aria-label='Attach brick group'
                                >
                                    <option value=''>+ Attach Brick Group...</option>
                                    {allPartModules.map(mod => (
                                        <option key={mod.id} value={mod.id}>{humanizeUvrIdentifier(mod.label || mod.id)}</option>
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
            <SignatureTabs
                mode='tabs'
                variant='segmented'
                size='sm'
                overflow='scroll'
                ariaLabel='Mix and match steps'
                idPrefix='uvr-tier'
                className='uvr-tier-bar'
                tabClassName='uvr-tier-tab'
                activeTabClassName='active'
                items={tierTabItems}
                activeId={activeTierTab}
                onChange={id => onTierTabChange(id as UvrTierTab)}
            />

            {statusNote && (
                <div className='uvr-status-note'>
                    <span>{statusNote}</span>
                    <button type='button' aria-label='Dismiss notice' onClick={() => setStatusNote(undefined)}>×</button>
                </div>
            )}

            {/* TIER 1: READY DESIGNS */}
            <SignatureTabPanel
                tabId='configs'
                activeId={activeTierTab}
                idPrefix='uvr-tier'
                className='uvr-tier-body'
            >
                    <div className='uvr-section-head'>
                        <span>Ready Designs</span>
                        <div className='uvr-head-actions'>
                            {bridge.versionId !== 'new' && (
                                <NavLink
                                    to={`/products/${bridge.productId}/versions/${bridge.versionId}/variants`}
                                    className='button stroke blue uvr-mini-btn'
                                    title='Open the Mix & Match Variants studio'
                                >
                                    Variants Studio
                                </NavLink>
                            )}
                            <button
                                type='button'
                                className='button fill green uvr-mini-btn'
                                onClick={() => setShowNewConfig(prev => !prev)}
                            >
                                <AddIcon/>
                                <span>New Design</span>
                            </button>
                        </div>
                    </div>

                    {showNewConfig && (
                        <form className='uvr-inline-form' onSubmit={event => {
                            void handleCreateConfig(event)
                        }}>
                            <input
                                type='text'
                                placeholder='Design name (e.g. Racing)'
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
                                            <span>{humanizeUvrIdentifier(feat.label || feat.id)}</span>
                                        </label>
                                    )
                                })}
                            </div>
                            <div className={`uvr-inline-validation ${newConfigValidation.valid ? 'valid' : 'invalid'}`}>
                                {newConfigValidation.valid ? (
                                    <>
                                        <CheckIcon/>
                                        <span>All chosen parts fit cleanly</span>
                                    </>
                                ) : (
                                    <>
                                        <ConflictIcon/>
                                        <span>
                                            {newConfigValidation.violations[0]
                                                ? humanizeUvrViolation(newConfigValidation.violations[0], featureById).headline
                                                : 'Some chosen parts do not fit yet'}
                                        </span>
                                    </>
                                )}
                            </div>
                            <div className='uvr-form-actions'>
                                <button type='submit' className='button fill green uvr-mini-btn' disabled={!newConfigName.trim()}>
                                    Save Design
                                </button>
                                <button type='button' className='button stroke gray uvr-mini-btn' onClick={() => setShowNewConfig(false)}>
                                    Cancel
                                </button>
                            </div>
                        </form>
                    )}

                    {uvrModel.configurations.length === 0 ? (
                        <div className='editor-empty-state'>No ready designs yet. Tap New Design to create one!</div>
                    ) : (
                        <div className='uvr-card-list'>
                            {uvrModel.configurations.map(cfg => {
                                const validation = validateUvrSelection(uvrModel, cfg.id)
                                const isPreviewing = previewConfigId === cfg.id
                                const derivedCount = deriveUvrVariant(uvrModel, cfg.id, { allowInvalid: true }).validation.bom.length
                                const friendlyCfgName = humanizeUvrIdentifier(cfg.name)
                                const plainViolation = !validation.valid && validation.violations[0]
                                    ? humanizeUvrViolation(validation.violations[0], featureById)
                                    : null
                                return (
                                    <div key={cfg.id} className={`uvr-card ${isPreviewing ? 'previewing' : ''} ${validation.valid ? '' : 'invalid'}`}>
                                        <div className='uvr-card-top'>
                                            <div className='uvr-card-title'>
                                                <strong>{friendlyCfgName}</strong>
                                                <span className={`uvr-valid-pill ${validation.valid ? 'valid' : 'invalid'}`}>
                                                    {validation.valid ? 'Ready' : 'Needs fix'}
                                                </span>
                                            </div>
                                            <div className='uvr-card-actions'>
                                                <button
                                                    type='button'
                                                    className={`uvr-icon-mini ${isPreviewing ? 'active' : ''}`}
                                                    title={isPreviewing ? 'Show full kit' : 'Preview this design in 3D'}
                                                    aria-label={`Preview ${friendlyCfgName}`}
                                                    onClick={() => onPreviewConfigChange(isPreviewing ? null : cfg.id)}
                                                >
                                                    {isPreviewing ? <HideIcon/> : <ShowIcon/>}
                                                </button>
                                                <button
                                                    type='button'
                                                    className='uvr-icon-mini danger'
                                                    title={`Delete ${friendlyCfgName}`}
                                                    aria-label={`Delete ${friendlyCfgName}`}
                                                    onClick={() => {
                                                        void handleDeleteConfig(cfg.id)
                                                    }}
                                                >
                                                    <DeleteIcon/>
                                                </button>
                                            </div>
                                        </div>
                                        <div className='uvr-card-meta'>
                                            <span>{cfg.requiredFeatures.length} part choice(s)</span>
                                            <span>{derivedCount} brick group(s)</span>
                                        </div>
                                        {plainViolation && (
                                            <div className='uvr-card-error'>
                                                <ConflictIcon/>
                                                <span>{plainViolation.headline}</span>
                                            </div>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    )}
            </SignatureTabPanel>

            {/* TIER 2: PART CHOICES & COMPATIBILITY RULES */}
            <SignatureTabPanel
                tabId='features'
                activeId={activeTierTab}
                idPrefix='uvr-tier'
                className='uvr-tier-body'
            >
                    <div className='uvr-section-head'>
                        <span>Part Choices</span>
                        <button
                            type='button'
                            className='button fill green uvr-mini-btn'
                            onClick={() => setShowNewFeature(prev => !prev)}
                        >
                            <AddIcon/>
                            <span>Choice</span>
                        </button>
                    </div>

                    {showNewFeature && (
                        <form className='uvr-inline-form' onSubmit={event => {
                            void handleCreateFeature(event)
                        }}>
                            <input
                                type='text'
                                placeholder='Choice name (e.g. HD Camera)'
                                value={newFeatDesc}
                                required={true}
                                onChange={event => setNewFeatDesc(event.currentTarget.value)}
                            />
                            <div className='uvr-form-row'>
                                <select value={newFeatPresence} onChange={e => setNewFeatPresence(e.currentTarget.value as UvrFeaturePresence)} aria-label='When included'>
                                    <option value='mandatory'>Always included</option>
                                    <option value='optional'>Optional add-on</option>
                                    <option value='derived'>Option inside a group</option>
                                </select>
                                <select value={newFeatNature} onChange={e => setNewFeatNature(e.currentTarget.value as UvrFeatureNature)} aria-label='Choice kind'>
                                    <option value='concrete'>Single part choice</option>
                                    <option value='abstract'>Choice group</option>
                                </select>
                                {newFeatNature === 'abstract' && (
                                    <select value={newFeatLogic} onChange={e => setNewFeatLogic(e.currentTarget.value as UvrGroupLogic)} aria-label='Group pick rule'>
                                        <option value='xor'>Pick 1 only</option>
                                        <option value='or'>Pick 1 or more</option>
                                        <option value='none'>Simple group</option>
                                    </select>
                                )}
                            </div>
                            {abstractGroups.length > 0 && (
                                <select value={newFeatParent} onChange={e => setNewFeatParent(e.currentTarget.value)} aria-label='Parent group'>
                                    <option value=''>Top-level choice</option>
                                    {abstractGroups.map(g => (
                                        <option key={g.id} value={g.id}>Inside: {humanizeUvrIdentifier(g.label || g.id)}</option>
                                    ))}
                                </select>
                            )}
                            <div className='uvr-form-actions'>
                                <button type='submit' className='button fill green uvr-mini-btn' disabled={!newFeatDesc.trim()}>
                                    Add Choice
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
                            <div className='editor-empty-state'>No part choices yet.</div>
                        )}
                    </div>

                    <div className='uvr-section-head uvr-subsection'>
                        <span>Compatibility Rules</span>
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
                                placeholder='Rule name (e.g. Heavy Battery)'
                                value={globalName}
                                required={true}
                                onChange={event => setGlobalName(event.currentTarget.value)}
                            />
                            {!showAdvancedGlobal ? (
                                <>
                                    <select
                                        value={ruleSourceId}
                                        onChange={event => setRuleSourceId(event.currentTarget.value)}
                                        aria-label='If picked choice'
                                    >
                                        <option value=''>If picked...</option>
                                        {allFeatures.map(f => (
                                            <option key={f.id} value={f.id}>{humanizeUvrIdentifier(f.label || f.id)}</option>
                                        ))}
                                    </select>
                                    <div className='uvr-form-row'>
                                        <select
                                            value={ruleRelation}
                                            onChange={event => setRuleRelation(event.currentTarget.value as 'needs' | 'excludes')}
                                            aria-label='Rule action'
                                        >
                                            <option value='needs'>Needs</option>
                                            <option value='excludes'>Can&apos;t mix with</option>
                                        </select>
                                        <select
                                            value={ruleTargetId}
                                            onChange={event => setRuleTargetId(event.currentTarget.value)}
                                            aria-label='Target choice'
                                        >
                                            <option value=''>Pick target...</option>
                                            {allFeatures
                                                .filter(f => f.id !== ruleSourceId)
                                                .map(f => (
                                                    <option key={f.id} value={f.id}>{humanizeUvrIdentifier(f.label || f.id)}</option>
                                                ))}
                                        </select>
                                    </div>
                                </>
                            ) : (
                                <input
                                    type='text'
                                    placeholder='Boolean expression (e.g. ft_c_a -> ft_c_b)'
                                    value={globalExpr}
                                    required={true}
                                    onChange={event => setGlobalExpr(event.currentTarget.value)}
                                />
                            )}
                            <div className='uvr-form-actions'>
                                <button
                                    type='button'
                                    className='button stroke gray uvr-mini-btn'
                                    onClick={() => {
                                        if (!showAdvancedGlobal && ruleSourceId && ruleTargetId && !globalExpr) {
                                            setGlobalExpr(`${ruleSourceId} -> ${ruleRelation === 'excludes' ? '!' : ''}${ruleTargetId}`)
                                        }
                                        setShowAdvancedGlobal(prev => !prev)
                                    }}
                                >
                                    {showAdvancedGlobal ? 'Simple Rule Builder' : 'Advanced formula'}
                                </button>
                            </div>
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
                                    <strong>{humanizeUvrIdentifier(cst.name)}</strong>
                                    <span>{humanizeGlobalConstraintExpr(cst.expression, featureById)}</span>
                                </div>
                                <button
                                    type='button'
                                    className='uvr-icon-mini danger'
                                    title={`Delete ${humanizeUvrIdentifier(cst.name)}`}
                                    aria-label={`Delete ${humanizeUvrIdentifier(cst.name)}`}
                                    onClick={() => {
                                        void applyUvrUpdate(
                                            removeUvrGlobalConstraint(getCurrentDoc(), cst.id),
                                            { note: `Removed rule "${humanizeUvrIdentifier(cst.name)}".` }
                                        )
                                    }}
                                >
                                    <DeleteIcon/>
                                </button>
                            </div>
                        ))}
                    </div>
            </SignatureTabPanel>

            {/* TIER 3: BRICK GROUPS */}
            <SignatureTabPanel
                tabId='parts'
                activeId={activeTierTab}
                idPrefix='uvr-tier'
                className='uvr-tier-body'
            >
                    <div className='uvr-section-head'>
                        <span>Brick Groups</span>
                        <button
                            type='button'
                            className='button fill green uvr-mini-btn'
                            onClick={() => setShowNewPart(prev => !prev)}
                        >
                            <AddIcon/>
                            <span>Group</span>
                        </button>
                    </div>

                    {showNewPart && (
                        <form className='uvr-inline-form' onSubmit={event => {
                            void handleCreatePartModule(event, bridge.selection.parts.length > 0)
                        }}>
                            <input
                                type='text'
                                placeholder='Group name (e.g. Motor Arm)'
                                value={newPartName}
                                required={true}
                                onChange={event => setNewPartName(event.currentTarget.value)}
                            />
                            <div className='uvr-form-actions'>
                                <button type='submit' className='button fill green uvr-mini-btn' disabled={!newPartName.trim()}>
                                    {bridge.selection.parts.length > 0
                                        ? `Group ${bridge.selection.parts.length} Selected Bricks`
                                        : 'Create Empty Brick Group'}
                                </button>
                                <button type='button' className='button stroke gray uvr-mini-btn' onClick={() => setShowNewPart(false)}>
                                    Cancel
                                </button>
                            </div>
                        </form>
                    )}

                    {allPartModules.length === 0 ? (
                        <div className='editor-empty-state'>No reusable brick groups yet.</div>
                    ) : (
                        <div className='uvr-card-list'>
                            {allPartModules.map(mod => {
                                const isHighlighted = highlightedIds.includes(mod.id)
                                const friendlyGroupName = humanizeUvrIdentifier(mod.label || mod.id)
                                return (
                                    <div key={mod.id} className='uvr-card'>
                                        <div className='uvr-card-top'>
                                            <div className='uvr-card-title'>
                                                <PartIcon/>
                                                <strong>{friendlyGroupName}</strong>
                                            </div>
                                            <div className='uvr-card-actions'>
                                                <button
                                                    type='button'
                                                    className={`uvr-icon-mini ${isHighlighted ? 'active' : ''}`}
                                                    title='Highlight all copies in 3D'
                                                    aria-label={`Highlight ${friendlyGroupName}`}
                                                    onClick={() => toggleHighlight(mod.id)}
                                                >
                                                    {isHighlighted ? <HideIcon/> : <ShowIcon/>}
                                                </button>
                                            </div>
                                        </div>
                                        <div className='uvr-card-meta'>
                                            <span>{mod.leafPartCount} brick{mod.leafPartCount === 1 ? '' : 's'}</span>
                                            <span>Used in {mod.usedByFeatures.length} choice(s) · {mod.instanceCount}×</span>
                                        </div>
                                        <div className='uvr-part-actions'>
                                            <button
                                                type='button'
                                                className='button stroke blue uvr-mini-btn'
                                                title='Paint every copy of this group with the active color'
                                                onClick={() => {
                                                    void handleRecolorPartModule(mod.id)
                                                }}
                                            >
                                                Paint with Active Color
                                            </button>
                                            {bridge.selection.parts.length > 0 && (
                                                <button
                                                    type='button'
                                                    className='button stroke green uvr-mini-btn'
                                                    onClick={() => {
                                                        void handleAppendSelectedToPartModule(mod.id)
                                                    }}
                                                >
                                                    + Add Selected Bricks
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    )}
            </SignatureTabPanel>
        </div>
    )
}
