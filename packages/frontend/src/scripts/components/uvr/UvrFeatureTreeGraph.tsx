import * as React from 'react'

import {
    canonicalizeUvrId,
    UvrFeatureNature,
    UvrFeatureNode,
    UvrFeaturePresence,
    UvrGroupLogic,
    UvrLocalConstraintType,
    UvrModel
} from 'productboard-ldraw'

import { humanizeUvrIdentifier, humanizeUvrPresence } from '../../functions/plainLabels'
import { InsertTargetAnchor } from '../../functions/uvrStudioHelpers'
import {
    AddIcon,
    CheckIcon,
    ChevronDownIcon,
    ChevronRightIcon,
    CloseIcon,
    ConflictIcon,
    DeleteIcon,
    EditIcon,
    LinkIcon,
    LockIcon,
    PartIcon,
    PinIcon
} from '../icons/EditorIcons'

export type FeatureTreeMode = 'configure' | 'structure'

export interface CrossTreeConstraintEdge {
    id: string
    fromId: string
    toId: string
    kind: UvrLocalConstraintType
    source: 'local' | 'global'
    fromLabel: string
    toLabel: string
}

export interface UvrFeatureTreeGraphProps {
    uvrModel: UvrModel
    mode: FeatureTreeMode
    readOnly?: boolean
    selectedFeatureIds: string[]
    activeFeatureIds: string[]
    conflictFeatureIds?: Set<string>
    focusedFeatureId: string | null
    hoveredFeatureId: string | null
    activeInsertTarget?: InsertTargetAnchor | null
    searchQuery?: string
    onToggleFeatureSelection: (featureId: string) => void
    onFocusFeature: (featureId: string | null) => void
    onHoverFeature: (featureId: string | null) => void
    onToggleInsertPin: (anchor: InsertTargetAnchor) => void
    onSelectPartModule?: (moduleId: string, featureId: string) => void
    onInspectPartModule?: (moduleId: string) => void
    onRenameFeature?: (featureId: string, newLabel: string) => void
    onUpdateFeatureMeta?: (
        featureId: string,
        updates: {
            presence?: UvrFeaturePresence
            nature?: UvrFeatureNature
            groupLogic?: UvrGroupLogic
        }
    ) => void
    onAddChildFeature?: (
        parentFeatureId: string | null,
        options: {
            desc: string
            presence: UvrFeaturePresence
            nature: UvrFeatureNature
            groupLogic?: UvrGroupLogic
        }
    ) => void
    onDeleteFeature?: (
        featureId: string,
        options: {
            childStrategy: 'reparent-to-parent' | 'move-to-root' | 'cascade'
            preserveBricks: boolean
        }
    ) => void
    onReparentFeature?: (featureId: string, newParentFeatureId: string | null) => void
    onLinkPartModuleToFeature?: (featureId: string, partModuleIdOrSubmodel: string) => void
    onAddLocalConstraint?: (featureId: string, type: UvrLocalConstraintType, targetFeatureId: string) => void
    onRemoveLocalConstraint?: (featureId: string, type: UvrLocalConstraintType, targetFeatureId: string) => void
}

export const UVR_FEATURE_DRAG_MIME = 'application/x-caddrive-uvr-feature'
export const UVR_PART_MODULE_DRAG_MIME = 'application/x-caddrive-uvr-part-module'

interface ArcSegment {
    id: string
    kind: UvrLocalConstraintType
    y1: number
    y2: number
    lane: number
    label: string
}

interface TreeBranchItem {
    node: UvrFeatureNode
    parentNode?: UvrFeatureNode
    depth: number
    isLast: boolean
    children: TreeBranchItem[]
}

function isFeatureDescendant(uvrModel: UvrModel, ancestorId: string, candidateId: string): boolean {
    const canonAncestor = canonicalizeUvrId(ancestorId)
    const canonCandidate = canonicalizeUvrId(candidateId)
    if (!canonAncestor || !canonCandidate) {
        return false
    }
    if (canonAncestor === canonCandidate) {
        return true
    }
    const visited = new Set<string>()
    const queue = [canonAncestor]
    while (queue.length > 0) {
        const cur = queue.shift()
        if (!cur || visited.has(cur)) {
            continue
        }
        visited.add(cur)
        const node = uvrModel.features[cur]
        if (!node) {
            continue
        }
        for (const childId of node.childFeatureIds) {
            if (childId === canonCandidate) {
                return true
            }
            if (!visited.has(childId)) {
                queue.push(childId)
            }
        }
    }
    return false
}

export function extractFeatureConstraintEdges(uvrModel: UvrModel): CrossTreeConstraintEdge[] {
    const edges: CrossTreeConstraintEdge[] = []
    const seenKeys = new Set<string>()
    const labelOf = (id: string): string => {
        const node = uvrModel.features[id]
        return node ? humanizeUvrIdentifier(node.label || node.submodelName) : humanizeUvrIdentifier(id)
    }

    const pushEdge = (fromId: string, toId: string, kind: UvrLocalConstraintType, source: 'local' | 'global') => {
        if (!fromId || !toId || fromId === toId) {
            return
        }
        if (!uvrModel.features[fromId] || !uvrModel.features[toId]) {
            return
        }
        const key = `${source}:${kind}:${fromId}->${toId}`
        if (seenKeys.has(key)) {
            return
        }
        seenKeys.add(key)
        edges.push({
            id: key,
            fromId,
            toId,
            kind,
            source,
            fromLabel: labelOf(fromId),
            toLabel: labelOf(toId)
        })
    }

    for (const node of Object.values(uvrModel.features)) {
        for (const cst of node.localConstraints) {
            for (const targetRaw of cst.targets) {
                const targetId = canonicalizeUvrId(targetRaw)
                pushEdge(node.id, targetId, cst.type, 'local')
            }
        }
    }

    for (const cst of uvrModel.globalConstraints) {
        const expr = cst.expression.trim()
        const impliesNotMatch = expr.match(/^(ft_[a-z0-9_]+)\s*->\s*!\s*(ft_[a-z0-9_]+)$/i)
        if (impliesNotMatch) {
            pushEdge(canonicalizeUvrId(impliesNotMatch[1]), canonicalizeUvrId(impliesNotMatch[2]), 'EXCL', 'global')
            continue
        }
        const nandMatch = expr.match(/^!\s*\(\s*(ft_[a-z0-9_]+)\s*&\s*(ft_[a-z0-9_]+)\s*\)$/i)
        if (nandMatch) {
            pushEdge(canonicalizeUvrId(nandMatch[1]), canonicalizeUvrId(nandMatch[2]), 'EXCL', 'global')
            continue
        }
        const impliesMatch = expr.match(/^(ft_[a-z0-9_]+)\s*->\s*(ft_[a-z0-9_]+)$/i)
        if (impliesMatch) {
            pushEdge(canonicalizeUvrId(impliesMatch[1]), canonicalizeUvrId(impliesMatch[2]), 'REQ', 'global')
        }
    }

    return edges
}

function nodeMatchesSearch(
    node: UvrFeatureNode,
    query: string,
    uvrModel: UvrModel,
    visited: Set<string> = new Set()
): boolean {
    if (!query) {
        return true
    }
    if (visited.has(node.id)) {
        return false
    }
    visited.add(node.id)
    const label = humanizeUvrIdentifier(node.label || node.submodelName).toLowerCase()
    if (label.includes(query)) {
        return true
    }
    for (const ref of node.partModuleRefs) {
        const mod = uvrModel.parts[ref.moduleId]
        const partLabel = humanizeUvrIdentifier(mod?.label || ref.moduleId).toLowerCase()
        if (partLabel.includes(query)) {
            return true
        }
    }
    return node.childFeatureIds.some(childId => {
        const child = uvrModel.features[childId]
        return child ? nodeMatchesSearch(child, query, uvrModel, visited) : false
    })
}

export const UvrFeatureTreeGraph: React.FC<UvrFeatureTreeGraphProps> = ({
    uvrModel,
    mode,
    readOnly = false,
    selectedFeatureIds,
    activeFeatureIds,
    conflictFeatureIds,
    focusedFeatureId,
    hoveredFeatureId,
    activeInsertTarget,
    searchQuery = '',
    onToggleFeatureSelection,
    onFocusFeature,
    onHoverFeature,
    onToggleInsertPin,
    onSelectPartModule,
    onInspectPartModule,
    onRenameFeature,
    onUpdateFeatureMeta,
    onAddChildFeature,
    onDeleteFeature,
    onReparentFeature,
    onLinkPartModuleToFeature,
    onAddLocalConstraint,
    onRemoveLocalConstraint
}) => {
    const isStructureEditable = mode === 'structure' && !readOnly

    const [collapsedIds, setCollapsedIds] = React.useState<Record<string, boolean>>({})
    const [editingId, setEditingId] = React.useState<string | null>(null)
    const [editingValue, setEditingValue] = React.useState('')
    const [logicPopoverId, setLogicPopoverId] = React.useState<string | null>(null)
    const [addChildForId, setAddChildForId] = React.useState<string | null>(null)
    const [newChildName, setNewChildName] = React.useState('')
    const [newChildPresence, setNewChildPresence] = React.useState<UvrFeaturePresence>('optional')
    const [newChildKind, setNewChildKind] = React.useState<'choice' | 'xor' | 'or' | 'group'>('choice')
    const [rulePopoverId, setRulePopoverId] = React.useState<string | null>(null)
    const [ruleType, setRuleType] = React.useState<UvrLocalConstraintType>('REQ')
    const [ruleTargetId, setRuleTargetId] = React.useState('')
    const [deleteConfirmId, setDeleteConfirmId] = React.useState<string | null>(null)
    const [draggedFeatureId, setDraggedFeatureId] = React.useState<string | null>(null)
    const [dropTargetId, setDropTargetId] = React.useState<string | 'root' | null>(null)
    const [dropTargetKind, setDropTargetKind] = React.useState<'feature' | 'part-module' | null>(null)

    const canvasRef = React.useRef<HTMLDivElement>(null)
    const cardRefs = React.useRef<Map<string, HTMLDivElement>>(new Map())
    const [svgSize, setSvgSize] = React.useState<{ width: number; height: number }>({ width: 0, height: 0 })
    const [arcSegments, setArcSegments] = React.useState<ArcSegment[]>([])

    const selectedSet = React.useMemo(
        () => new Set(selectedFeatureIds.map(id => canonicalizeUvrId(id))),
        [selectedFeatureIds]
    )
    const activeSet = React.useMemo(
        () => new Set(activeFeatureIds.map(id => canonicalizeUvrId(id))),
        [activeFeatureIds]
    )

    const normalizedQuery = searchQuery.trim().toLowerCase()
    const allFeatureList = React.useMemo(
        () => Object.values(uvrModel.features).sort((a, b) => a.label.localeCompare(b.label)),
        [uvrModel]
    )

    const allConstraintEdges = React.useMemo(() => extractFeatureConstraintEdges(uvrModel), [uvrModel])

    const activeAnchorFeatureId = hoveredFeatureId || focusedFeatureId
    const relevantEdges = React.useMemo(() => {
        if (!activeAnchorFeatureId) {
            return []
        }
        return allConstraintEdges.filter(
            edge => edge.fromId === activeAnchorFeatureId || edge.toId === activeAnchorFeatureId
        )
    }, [allConstraintEdges, activeAnchorFeatureId])

    const connectedPartnerIds = React.useMemo(() => {
        const set = new Set<string>()
        for (const edge of relevantEdges) {
            set.add(edge.fromId)
            set.add(edge.toId)
        }
        return set
    }, [relevantEdges])

    const edgesByFeature = React.useMemo(() => {
        const map = new Map<string, CrossTreeConstraintEdge[]>()
        for (const edge of allConstraintEdges) {
            const list = map.get(edge.fromId) || []
            list.push(edge)
            map.set(edge.fromId, list)
        }
        return map
    }, [allConstraintEdges])

    // Build cycle-safe tree roots + orphans
    const treeRoots = React.useMemo<TreeBranchItem[]>(() => {
        const visited = new Set<string>()
        const buildBranch = (
            featureId: string,
            parentNode: UvrFeatureNode | undefined,
            depth: number,
            isLast: boolean
        ): TreeBranchItem | null => {
            if (visited.has(featureId)) {
                return null
            }
            const node = uvrModel.features[featureId]
            if (!node) {
                return null
            }
            if (normalizedQuery && !nodeMatchesSearch(node, normalizedQuery, uvrModel)) {
                return null
            }
            visited.add(featureId)
            const visibleChildIds = node.childFeatureIds.filter(childId => {
                const child = uvrModel.features[childId]
                if (!child || visited.has(childId)) {
                    return false
                }
                return !normalizedQuery || nodeMatchesSearch(child, normalizedQuery, uvrModel)
            })
            const children: TreeBranchItem[] = []
            visibleChildIds.forEach((childId, index) => {
                const branch = buildBranch(childId, node, depth + 1, index === visibleChildIds.length - 1)
                if (branch) {
                    children.push(branch)
                }
            })
            return { node, parentNode, depth, isLast, children }
        }

        const rootCandidates = [...uvrModel.rootFeatureIds]
        for (const id of Object.keys(uvrModel.features)) {
            if (!rootCandidates.includes(id)) {
                const node = uvrModel.features[id]
                if (node && node.parentIds.length === 0) {
                    rootCandidates.push(id)
                }
            }
        }
        for (const id of Object.keys(uvrModel.features)) {
            if (!rootCandidates.includes(id)) {
                rootCandidates.push(id)
            }
        }

        const filteredCandidates = rootCandidates.filter((id, idx) => {
            if (rootCandidates.indexOf(id) !== idx) {
                return false
            }
            const node = uvrModel.features[id]
            return Boolean(node && (!normalizedQuery || nodeMatchesSearch(node, normalizedQuery, uvrModel)))
        })

        const items: TreeBranchItem[] = []
        filteredCandidates.forEach((id, index) => {
            if (!visited.has(id)) {
                const branch = buildBranch(id, undefined, 0, index === filteredCandidates.length - 1)
                if (branch) {
                    items.push(branch)
                }
            }
        })
        return items
    }, [uvrModel, normalizedQuery])

    const registerCardRef = React.useCallback((featureId: string) => (el: HTMLDivElement | null) => {
        if (el) {
            cardRefs.current.set(featureId, el)
        } else {
            cardRefs.current.delete(featureId)
        }
    }, [])

    const recomputeArcs = React.useCallback(() => {
        const canvas = canvasRef.current
        if (!canvas || relevantEdges.length === 0) {
            setArcSegments([])
            return
        }
        const canvasRect = canvas.getBoundingClientRect()
        if (canvasRect.width <= 0 || canvasRect.height <= 0) {
            setArcSegments([])
            return
        }
        const nextArcs: ArcSegment[] = []
        relevantEdges.forEach((edge, idx) => {
            const fromEl = cardRefs.current.get(edge.fromId)
            const toEl = cardRefs.current.get(edge.toId)
            if (!fromEl || !toEl) {
                return
            }
            const fromRect = fromEl.getBoundingClientRect()
            const toRect = toEl.getBoundingClientRect()
            const y1 = fromRect.top - canvasRect.top + fromRect.height / 2
            const y2 = toRect.top - canvasRect.top + toRect.height / 2
            nextArcs.push({
                id: edge.id,
                kind: edge.kind,
                y1,
                y2,
                lane: idx % 3,
                label: edge.kind === 'REQ' ? `Needs ${edge.toLabel}` : `Can't mix with ${edge.toLabel}`
            })
        })
        setSvgSize({ width: Math.round(canvasRect.width), height: Math.round(canvasRect.height) })
        setArcSegments(nextArcs)
    }, [relevantEdges])

    React.useLayoutEffect(() => {
        recomputeArcs()
    }, [recomputeArcs, treeRoots, collapsedIds, mode, editingId, logicPopoverId, addChildForId, rulePopoverId, deleteConfirmId])

    React.useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas || typeof ResizeObserver === 'undefined') {
            return undefined
        }
        const observer = new ResizeObserver(() => {
            recomputeArcs()
        })
        observer.observe(canvas)
        return () => observer.disconnect()
    }, [recomputeArcs])

    const jumpToFeature = React.useCallback((featureId: string) => {
        onFocusFeature(featureId)
        const el = cardRefs.current.get(featureId)
        if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        }
    }, [onFocusFeature])

    const toggleCollapse = React.useCallback((featureId: string) => {
        setCollapsedIds(prev => ({ ...prev, [featureId]: !prev[featureId] }))
    }, [])

    const startRename = React.useCallback((node: UvrFeatureNode) => {
        if (!isStructureEditable) {
            return
        }
        setEditingId(node.id)
        setEditingValue(humanizeUvrIdentifier(node.label || node.submodelName))
        setLogicPopoverId(null)
        setAddChildForId(null)
        setRulePopoverId(null)
        setDeleteConfirmId(null)
    }, [isStructureEditable])

    const commitRename = React.useCallback(() => {
        if (!editingId) {
            return
        }
        const trimmed = editingValue.trim()
        if (trimmed && onRenameFeature) {
            onRenameFeature(editingId, trimmed)
        }
        setEditingId(null)
        setEditingValue('')
    }, [editingId, editingValue, onRenameFeature])

    const openAddChild = React.useCallback((parentId: string | null) => {
        setAddChildForId(parentId || '__root__')
        setNewChildName('')
        setNewChildPresence('optional')
        setNewChildKind('choice')
        setLogicPopoverId(null)
        setRulePopoverId(null)
        setDeleteConfirmId(null)
        if (parentId) {
            setCollapsedIds(prev => ({ ...prev, [parentId]: false }))
        }
    }, [])

    const submitAddChild = React.useCallback((parentId: string | null) => {
        const trimmed = newChildName.trim()
        if (!trimmed || !onAddChildFeature) {
            return
        }
        const nature: UvrFeatureNature = newChildKind === 'choice' ? 'concrete' : 'abstract'
        const groupLogic: UvrGroupLogic = newChildKind === 'xor' ? 'xor' : newChildKind === 'or' ? 'or' : 'none'
        onAddChildFeature(parentId, {
            desc: trimmed,
            presence: newChildPresence,
            nature,
            groupLogic
        })
        setAddChildForId(null)
        setNewChildName('')
    }, [newChildName, newChildPresence, newChildKind, onAddChildFeature])

    const openRulePopover = React.useCallback((node: UvrFeatureNode) => {
        const firstOther = allFeatureList.find(f => f.id !== node.id)
        setRulePopoverId(prev => (prev === node.id ? null : node.id))
        setRuleType('REQ')
        setRuleTargetId(firstOther?.id || '')
        setLogicPopoverId(null)
        setAddChildForId(null)
        setDeleteConfirmId(null)
    }, [allFeatureList])

    const handleCardDragOver = (event: React.DragEvent<HTMLDivElement>, targetNode: UvrFeatureNode) => {
        if (!isStructureEditable) {
            return
        }
        const types = Array.from(event.dataTransfer?.types || [])
        if (types.includes(UVR_PART_MODULE_DRAG_MIME)) {
            event.preventDefault()
            event.dataTransfer.dropEffect = 'link'
            setDropTargetId(targetNode.id)
            setDropTargetKind('part-module')
            return
        }
        if (types.includes(UVR_FEATURE_DRAG_MIME) || draggedFeatureId) {
            const sourceId = draggedFeatureId || event.dataTransfer.getData(UVR_FEATURE_DRAG_MIME)
            if (sourceId && (sourceId === targetNode.id || isFeatureDescendant(uvrModel, sourceId, targetNode.id))) {
                return
            }
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            setDropTargetId(targetNode.id)
            setDropTargetKind('feature')
        }
    }

    const handleCardDrop = (event: React.DragEvent<HTMLDivElement>, targetNode: UvrFeatureNode) => {
        if (!isStructureEditable) {
            return
        }
        const modulePayload = event.dataTransfer?.getData(UVR_PART_MODULE_DRAG_MIME)
        if (modulePayload && onLinkPartModuleToFeature) {
            event.preventDefault()
            onLinkPartModuleToFeature(targetNode.id, modulePayload)
            setDropTargetId(null)
            setDropTargetKind(null)
            return
        }
        const featurePayload = event.dataTransfer?.getData(UVR_FEATURE_DRAG_MIME) || draggedFeatureId
        if (featurePayload && onReparentFeature) {
            if (featurePayload !== targetNode.id && !isFeatureDescendant(uvrModel, featurePayload, targetNode.id)) {
                event.preventDefault()
                onReparentFeature(featurePayload, targetNode.id)
            }
        }
        setDraggedFeatureId(null)
        setDropTargetId(null)
        setDropTargetKind(null)
    }

    const renderAddChildForm = (parentId: string | null) => (
        <div
            className='uvr-ft-inline-popover'
            onClick={event => event.stopPropagation()}
        >
            <div className='uvr-ft-popover-head'>
                <strong>{parentId ? 'Add nested choice' : 'Add top-level choice'}</strong>
                <button
                    type='button'
                    className='uvr-icon-mini'
                    aria-label='Cancel adding choice'
                    onClick={() => setAddChildForId(null)}
                >
                    <CloseIcon/>
                </button>
            </div>
            <div className='uvr-ft-popover-row'>
                <input
                    type='text'
                    value={newChildName}
                    placeholder='e.g. Carbon Frame, LED Kit...'
                    aria-label='Choice name'
                    autoFocus
                    onChange={event => setNewChildName(event.currentTarget.value)}
                    onKeyDown={event => {
                        if (event.key === 'Enter') {
                            event.preventDefault()
                            submitAddChild(parentId)
                        } else if (event.key === 'Escape') {
                            setAddChildForId(null)
                        }
                    }}
                />
            </div>
            <div className='uvr-ft-popover-row'>
                <select
                    aria-label='Included behavior'
                    value={newChildPresence}
                    onChange={event => setNewChildPresence(event.currentTarget.value as UvrFeaturePresence)}
                >
                    <option value='optional'>Optional add-on</option>
                    <option value='mandatory'>Always included</option>
                </select>
                <select
                    aria-label='Choice type'
                    value={newChildKind}
                    onChange={event => setNewChildKind(event.currentTarget.value as 'choice' | 'xor' | 'or' | 'group')}
                >
                    <option value='choice'>Part Choice</option>
                    <option value='xor'>Group: Pick 1</option>
                    <option value='or'>Group: Pick 1+</option>
                    <option value='group'>Group: Standard</option>
                </select>
            </div>
            <div className='uvr-ft-popover-actions'>
                <button
                    type='button'
                    className='button fill blue uvr-mini-btn'
                    disabled={!newChildName.trim()}
                    onClick={() => submitAddChild(parentId)}
                >
                    <AddIcon/>
                    <span>Add</span>
                </button>
            </div>
        </div>
    )

    const renderBranch = (branch: TreeBranchItem): React.ReactNode => {
        const { node, parentNode, depth, isLast, children } = branch
        const hasChildren = children.length > 0
        const isCollapsed = Boolean(collapsedIds[node.id])
        const isActive = activeSet.has(node.id)
        const isSelected = selectedSet.has(node.id)
        const isFocused = focusedFeatureId === node.id
        const isConflict = Boolean(conflictFeatureIds?.has(node.id))
        const isArcPartner = Boolean(activeAnchorFeatureId && connectedPartnerIds.has(node.id) && node.id !== activeAnchorFeatureId)
        const isPinnedFeature = activeInsertTarget?.kind === 'feature' && canonicalizeUvrId(activeInsertTarget.id) === node.id

        const displayName = humanizeUvrIdentifier(node.label || node.submodelName)
        const presenceInfo = humanizeUvrPresence(node.presence, node.nature === 'abstract' ? node.groupLogic : 'none')
        const parentLogic = parentNode?.nature === 'abstract' ? parentNode.groupLogic : 'none'
        const isXorChoice = parentLogic === 'xor'
        const isOrChoice = parentLogic === 'or'
        const isOptionalStandalone = !isXorChoice && !isOrChoice && node.presence === 'optional'
        const isAlwaysStandalone = !isXorChoice && !isOrChoice && node.presence === 'mandatory'

        const nodeEdges = edgesByFeature.get(node.id) || []
        const hasBricksOrParts = node.partModuleRefs.length > 0 || node.directLeafCount > 0 || hasChildren

        const isDropFeature = dropTargetId === node.id && dropTargetKind === 'feature'
        const isDropPart = dropTargetId === node.id && dropTargetKind === 'part-module'

        const cardClasses = [
            'uvr-ft-card',
            node.nature === 'abstract' ? 'is-group' : 'is-concrete',
            isActive ? 'is-active' : '',
            isFocused ? 'is-focused' : '',
            isConflict ? 'is-conflict' : '',
            isArcPartner ? 'is-arc-partner' : '',
            isPinnedFeature ? 'is-pinned' : '',
            isDropFeature ? 'is-drop-target-feature' : '',
            isDropPart ? 'is-drop-target-part' : ''
        ].filter(Boolean).join(' ')

        return (
            <div
                key={node.id}
                className={`uvr-ft-branch ${depth > 0 ? 'has-parent' : ''} ${isLast ? 'is-last' : ''}`}
            >
                {depth > 0 && (
                    <div className={`uvr-ft-rail ${isLast ? 'is-last' : ''}`} aria-hidden='true'>
                        {!isLast && (
                            <svg className='uvr-ft-rail-stem' viewBox='0 0 20 100' preserveAspectRatio='none'>
                                <line
                                    x1='10'
                                    y1='0'
                                    x2='10'
                                    y2='100'
                                    vectorEffect='non-scaling-stroke'
                                    className={node.presence === 'optional' ? 'is-dashed' : ''}
                                />
                            </svg>
                        )}
                        <svg className='uvr-ft-elbow-svg' viewBox='0 0 20 34'>
                            <path
                                d={isLast ? 'M 10 0 L 10 17 L 19 17' : 'M 10 0 L 10 34 M 10 17 L 19 17'}
                                className={node.presence === 'optional' ? 'is-dashed' : ''}
                            />
                            {node.presence === 'mandatory' ? (
                                <circle cx='18' cy='17' r='2.8' className='uvr-ft-edge-dot is-mandatory'/>
                            ) : (
                                <circle cx='18' cy='17' r='2.8' className='uvr-ft-edge-dot is-optional'/>
                            )}
                        </svg>
                    </div>
                )}

                <div className='uvr-ft-branch-body'>
                    <div
                        ref={registerCardRef(node.id)}
                        className={cardClasses}
                        tabIndex={0}
                        draggable={isStructureEditable}
                        onMouseEnter={() => onHoverFeature(node.id)}
                        onMouseLeave={() => onHoverFeature(null)}
                        onClick={() => onFocusFeature(node.id)}
                        onKeyDown={event => {
                            if (event.key === 'Enter' && mode === 'configure' && !isAlwaysStandalone) {
                                event.preventDefault()
                                onToggleFeatureSelection(node.id)
                            }
                        }}
                        onDragStart={event => {
                            if (!isStructureEditable) {
                                return
                            }
                            setDraggedFeatureId(node.id)
                            event.dataTransfer.effectAllowed = 'move'
                            event.dataTransfer.setData(UVR_FEATURE_DRAG_MIME, node.id)
                            event.dataTransfer.setData('text/plain', node.id)
                        }}
                        onDragEnd={() => {
                            setDraggedFeatureId(null)
                            setDropTargetId(null)
                            setDropTargetKind(null)
                        }}
                        onDragOver={event => handleCardDragOver(event, node)}
                        onDragLeave={() => {
                            if (dropTargetId === node.id) {
                                setDropTargetId(null)
                                setDropTargetKind(null)
                            }
                        }}
                        onDrop={event => handleCardDrop(event, node)}
                    >
                        <div className='uvr-ft-card-main'>
                            {hasChildren ? (
                                <button
                                    type='button'
                                    className='uvr-ft-collapse-btn'
                                    aria-label={isCollapsed ? `Expand ${displayName}` : `Collapse ${displayName}`}
                                    aria-expanded={!isCollapsed}
                                    onClick={event => {
                                        event.stopPropagation()
                                        toggleCollapse(node.id)
                                    }}
                                >
                                    {isCollapsed ? <ChevronRightIcon/> : <ChevronDownIcon/>}
                                </button>
                            ) : (
                                <span className='uvr-ft-leaf-spacer' aria-hidden='true'/>
                            )}

                            {mode === 'configure' && (
                                isXorChoice ? (
                                    <button
                                        type='button'
                                        role='radio'
                                        aria-checked={isSelected || isActive}
                                        aria-label={`Choose ${displayName}`}
                                        className={`uvr-ft-selector is-radio ${(isSelected || isActive) ? 'is-checked' : ''}`}
                                        onClick={event => {
                                            event.stopPropagation()
                                            onToggleFeatureSelection(node.id)
                                        }}
                                    >
                                        <span className='uvr-ft-radio-dot'/>
                                    </button>
                                ) : (isOrChoice || isOptionalStandalone) ? (
                                    <button
                                        type='button'
                                        role='checkbox'
                                        aria-checked={isActive}
                                        aria-label={`${isActive ? 'Turn off' : 'Turn on'} ${displayName}`}
                                        className={`uvr-ft-selector is-checkbox ${isActive ? 'is-checked' : ''}`}
                                        onClick={event => {
                                            event.stopPropagation()
                                            onToggleFeatureSelection(node.id)
                                        }}
                                    >
                                        {isActive && <CheckIcon/>}
                                    </button>
                                ) : (
                                    <span
                                        className='uvr-ft-selector is-always'
                                        title='Always included in every design'
                                        aria-label='Always included'
                                    >
                                        <LockIcon/>
                                    </span>
                                )
                            )}

                            <div className='uvr-ft-title-wrap'>
                                {editingId === node.id ? (
                                    <input
                                        type='text'
                                        className='uvr-ft-rename-input'
                                        value={editingValue}
                                        aria-label={`Rename ${displayName}`}
                                        autoFocus
                                        onClick={event => event.stopPropagation()}
                                        onChange={event => setEditingValue(event.currentTarget.value)}
                                        onBlur={commitRename}
                                        onKeyDown={event => {
                                            if (event.key === 'Enter') {
                                                event.preventDefault()
                                                commitRename()
                                            } else if (event.key === 'Escape') {
                                                setEditingId(null)
                                            }
                                        }}
                                    />
                                ) : (
                                    <span
                                        className='uvr-ft-title'
                                        title={displayName}
                                        onDoubleClick={event => {
                                            if (isStructureEditable) {
                                                event.stopPropagation()
                                                startRename(node)
                                            }
                                        }}
                                    >
                                        {displayName}
                                    </span>
                                )}
                            </div>

                            <div className='uvr-ft-card-badges'>
                                {isStructureEditable ? (
                                    <button
                                        type='button'
                                        className={`uvr-ft-logic-pill tone-${presenceInfo.tone}`}
                                        title={`${presenceInfo.helper} (click to change)`}
                                        onClick={event => {
                                            event.stopPropagation()
                                            setLogicPopoverId(prev => (prev === node.id ? null : node.id))
                                            setAddChildForId(null)
                                            setRulePopoverId(null)
                                            setDeleteConfirmId(null)
                                        }}
                                    >
                                        {node.nature === 'abstract' && node.groupLogic === 'xor'
                                            ? 'Pick 1'
                                            : node.nature === 'abstract' && node.groupLogic === 'or'
                                                ? 'Pick 1+'
                                                : node.presence === 'mandatory'
                                                    ? 'Always'
                                                    : 'Optional'}
                                    </button>
                                ) : (
                                    <span
                                        className={`uvr-ft-logic-pill tone-${presenceInfo.tone}`}
                                        title={presenceInfo.helper}
                                    >
                                        {node.nature === 'abstract' && node.groupLogic === 'xor'
                                            ? 'Pick 1'
                                            : node.nature === 'abstract' && node.groupLogic === 'or'
                                                ? 'Pick 1+'
                                                : node.presence === 'mandatory'
                                                    ? 'Always'
                                                    : 'Optional'}
                                    </span>
                                )}

                                {!readOnly && (
                                    <button
                                        type='button'
                                        className={`uvr-icon-mini uvr-ft-pin-btn ${isPinnedFeature ? 'active' : ''}`}
                                        title={isPinnedFeature ? 'Unpin brick insert target' : `Place new bricks in ${displayName}`}
                                        aria-label={isPinnedFeature ? `Unpin ${displayName}` : `Place new bricks in ${displayName}`}
                                        aria-pressed={isPinnedFeature}
                                        onClick={event => {
                                            event.stopPropagation()
                                            onToggleInsertPin({
                                                kind: 'feature',
                                                id: node.id,
                                                submodelName: node.submodelName,
                                                label: displayName
                                            })
                                        }}
                                    >
                                        <PinIcon/>
                                    </button>
                                )}
                            </div>
                        </div>

                        {(node.partModuleRefs.length > 0 || node.directLeafCount > 0) && (
                            <div className='uvr-ft-parts-row'>
                                {node.partModuleRefs.map(ref => {
                                    const mod = uvrModel.parts[ref.moduleId]
                                    const partName = humanizeUvrIdentifier(mod?.label || ref.moduleId)
                                    const isPinnedPart = activeInsertTarget?.kind === 'part-module'
                                        && canonicalizeUvrId(activeInsertTarget.submodelName || activeInsertTarget.id) === ref.moduleId
                                    return (
                                        <span key={ref.moduleId} className={`uvr-ft-part-chip ${isPinnedPart ? 'is-pinned' : ''}`}>
                                            <button
                                                type='button'
                                                className='uvr-ft-part-chip-main'
                                                title={`${partName}${mod ? ` (${mod.leafPartCount} bricks)` : ''}`}
                                                onClick={event => {
                                                    event.stopPropagation()
                                                    onSelectPartModule?.(ref.moduleId, node.id)
                                                }}
                                            >
                                                <PartIcon/>
                                                <span>{partName}</span>
                                                {ref.count > 1 && <span className='uvr-ft-part-count'>×{ref.count}</span>}
                                                {mod && <span className='uvr-ft-part-bricks'>({mod.leafPartCount})</span>}
                                            </button>
                                            {!readOnly && (
                                                <button
                                                    type='button'
                                                    className={`uvr-ft-chip-action ${isPinnedPart ? 'active' : ''}`}
                                                    title={isPinnedPart ? 'Unpin brick group' : `Place new bricks in ${partName}`}
                                                    aria-label={`Pin ${partName} for new bricks`}
                                                    onClick={event => {
                                                        event.stopPropagation()
                                                        onToggleInsertPin({
                                                            kind: 'part-module',
                                                            id: ref.moduleId,
                                                            submodelName: mod?.submodelName || `${ref.moduleId}.ldr`,
                                                            label: partName
                                                        })
                                                    }}
                                                >
                                                    <PinIcon/>
                                                </button>
                                            )}
                                            {onInspectPartModule && (
                                                <button
                                                    type='button'
                                                    className='uvr-ft-chip-action'
                                                    title={`Inspect ${partName} in Parts`}
                                                    aria-label={`Inspect ${partName} in Parts`}
                                                    onClick={event => {
                                                        event.stopPropagation()
                                                        onInspectPartModule(ref.moduleId)
                                                    }}
                                                >
                                                    →
                                                </button>
                                            )}
                                        </span>
                                    )
                                })}
                                {node.directLeafCount > 0 && node.partModuleRefs.length === 0 && (
                                    <span className='uvr-ft-direct-count'>
                                        {node.directLeafCount} {node.directLeafCount === 1 ? 'brick' : 'bricks'}
                                    </span>
                                )}
                            </div>
                        )}

                        {nodeEdges.length > 0 && (
                            <div className='uvr-ft-rules-row'>
                                {nodeEdges.map(edge => (
                                    <span
                                        key={edge.id}
                                        className={`uvr-cst-pill ${edge.kind === 'REQ' ? 'cst-req' : 'cst-excl'}`}
                                    >
                                        <button
                                            type='button'
                                            className='uvr-ft-rule-jump'
                                            title={`Jump to ${edge.toLabel}`}
                                            onClick={event => {
                                                event.stopPropagation()
                                                jumpToFeature(edge.toId)
                                            }}
                                        >
                                            {edge.kind === 'REQ' ? `Needs: ${edge.toLabel}` : `Can't mix with: ${edge.toLabel}`}
                                        </button>
                                        {isStructureEditable && edge.source === 'local' && onRemoveLocalConstraint && (
                                            <button
                                                type='button'
                                                aria-label={`Remove rule for ${edge.toLabel}`}
                                                title='Remove rule'
                                                onClick={event => {
                                                    event.stopPropagation()
                                                    onRemoveLocalConstraint(node.id, edge.kind, edge.toId)
                                                }}
                                            >
                                                ×
                                            </button>
                                        )}
                                    </span>
                                ))}
                            </div>
                        )}

                        {isStructureEditable && (
                            <div className='uvr-ft-structure-bar' onClick={event => event.stopPropagation()}>
                                <button
                                    type='button'
                                    className='uvr-ft-action-btn'
                                    title='Rename choice'
                                    onClick={() => startRename(node)}
                                >
                                    <EditIcon/>
                                    <span>Rename</span>
                                </button>
                                <button
                                    type='button'
                                    className='uvr-ft-action-btn'
                                    title='Add nested choice'
                                    onClick={() => openAddChild(node.id)}
                                >
                                    <AddIcon/>
                                    <span>Child</span>
                                </button>
                                <button
                                    type='button'
                                    className='uvr-ft-action-btn'
                                    title='Add compatibility rule'
                                    onClick={() => openRulePopover(node)}
                                >
                                    <LinkIcon/>
                                    <span>Rule</span>
                                </button>
                                <button
                                    type='button'
                                    className='uvr-ft-action-btn is-danger'
                                    title='Delete choice'
                                    onClick={() => {
                                        setDeleteConfirmId(prev => (prev === node.id ? null : node.id))
                                        setLogicPopoverId(null)
                                        setAddChildForId(null)
                                        setRulePopoverId(null)
                                    }}
                                >
                                    <DeleteIcon/>
                                </button>
                            </div>
                        )}

                        {isStructureEditable && logicPopoverId === node.id && onUpdateFeatureMeta && (
                            <div className='uvr-ft-inline-popover' onClick={event => event.stopPropagation()}>
                                <div className='uvr-ft-popover-head'>
                                    <strong>Choice Behavior</strong>
                                    <button
                                        type='button'
                                        className='uvr-icon-mini'
                                        aria-label='Close behavior settings'
                                        onClick={() => setLogicPopoverId(null)}
                                    >
                                        <CloseIcon/>
                                    </button>
                                </div>
                                <div className='uvr-ft-popover-row'>
                                    <button
                                        type='button'
                                        className={`button ${node.presence === 'mandatory' ? 'fill' : 'stroke'} blue uvr-mini-btn`}
                                        onClick={() => onUpdateFeatureMeta(node.id, { presence: 'mandatory' })}
                                    >
                                        Always included
                                    </button>
                                    <button
                                        type='button'
                                        className={`button ${node.presence === 'optional' ? 'fill' : 'stroke'} blue uvr-mini-btn`}
                                        onClick={() => onUpdateFeatureMeta(node.id, { presence: 'optional' })}
                                    >
                                        Optional
                                    </button>
                                </div>
                                <div className='uvr-ft-popover-row'>
                                    <button
                                        type='button'
                                        className={`button ${node.nature === 'concrete' ? 'fill' : 'stroke'} gray uvr-mini-btn`}
                                        onClick={() => onUpdateFeatureMeta(node.id, { nature: 'concrete', groupLogic: 'none' })}
                                    >
                                        Part Choice
                                    </button>
                                    <button
                                        type='button'
                                        className={`button ${node.nature === 'abstract' && node.groupLogic === 'xor' ? 'fill' : 'stroke'} gray uvr-mini-btn`}
                                        onClick={() => onUpdateFeatureMeta(node.id, { nature: 'abstract', groupLogic: 'xor' })}
                                    >
                                        Pick 1
                                    </button>
                                    <button
                                        type='button'
                                        className={`button ${node.nature === 'abstract' && node.groupLogic === 'or' ? 'fill' : 'stroke'} gray uvr-mini-btn`}
                                        onClick={() => onUpdateFeatureMeta(node.id, { nature: 'abstract', groupLogic: 'or' })}
                                    >
                                        Pick 1+
                                    </button>
                                    <button
                                        type='button'
                                        className={`button ${node.nature === 'abstract' && node.groupLogic === 'none' ? 'fill' : 'stroke'} gray uvr-mini-btn`}
                                        onClick={() => onUpdateFeatureMeta(node.id, { nature: 'abstract', groupLogic: 'none' })}
                                    >
                                        Group
                                    </button>
                                </div>
                            </div>
                        )}

                        {isStructureEditable && rulePopoverId === node.id && onAddLocalConstraint && (
                            <div className='uvr-ft-inline-popover' onClick={event => event.stopPropagation()}>
                                <div className='uvr-ft-popover-head'>
                                    <strong>Add Rule for {displayName}</strong>
                                    <button
                                        type='button'
                                        className='uvr-icon-mini'
                                        aria-label='Close rule builder'
                                        onClick={() => setRulePopoverId(null)}
                                    >
                                        <CloseIcon/>
                                    </button>
                                </div>
                                <div className='uvr-ft-popover-row'>
                                    <select
                                        aria-label='Rule relationship'
                                        value={ruleType}
                                        onChange={event => setRuleType(event.currentTarget.value as UvrLocalConstraintType)}
                                    >
                                        <option value='REQ'>Needs</option>
                                        <option value='EXCL'>Can&apos;t mix with</option>
                                    </select>
                                    <select
                                        aria-label='Target choice'
                                        value={ruleTargetId}
                                        onChange={event => setRuleTargetId(event.currentTarget.value)}
                                    >
                                        {allFeatureList
                                            .filter(candidate => candidate.id !== node.id)
                                            .map(candidate => (
                                                <option key={candidate.id} value={candidate.id}>
                                                    {humanizeUvrIdentifier(candidate.label || candidate.submodelName)}
                                                </option>
                                            ))}
                                    </select>
                                </div>
                                <div className='uvr-ft-popover-actions'>
                                    <button
                                        type='button'
                                        className='button fill blue uvr-mini-btn'
                                        disabled={!ruleTargetId}
                                        onClick={() => {
                                            if (ruleTargetId) {
                                                onAddLocalConstraint(node.id, ruleType, ruleTargetId)
                                                setRulePopoverId(null)
                                            }
                                        }}
                                    >
                                        <ConflictIcon/>
                                        <span>Save Rule</span>
                                    </button>
                                </div>
                            </div>
                        )}

                        {isStructureEditable && deleteConfirmId === node.id && onDeleteFeature && (
                            <div className='uvr-ft-inline-popover is-danger' onClick={event => event.stopPropagation()}>
                                <div className='uvr-ft-popover-head'>
                                    <strong>Remove &ldquo;{displayName}&rdquo;?</strong>
                                    <button
                                        type='button'
                                        className='uvr-icon-mini'
                                        aria-label='Cancel remove'
                                        onClick={() => setDeleteConfirmId(null)}
                                    >
                                        <CloseIcon/>
                                    </button>
                                </div>
                                <p className='uvr-ft-confirm-hint'>
                                    {hasBricksOrParts
                                        ? 'Existing bricks stay safe and move to the parent or unassigned parts.'
                                        : 'This choice will be removed from the tree and any design presets.'}
                                </p>
                                <div className='uvr-ft-popover-actions'>
                                    <button
                                        type='button'
                                        className='button fill red uvr-mini-btn'
                                        onClick={() => {
                                            onDeleteFeature(node.id, {
                                                childStrategy: 'reparent-to-parent',
                                                preserveBricks: true
                                            })
                                            setDeleteConfirmId(null)
                                        }}
                                    >
                                        Move Bricks Out &amp; Delete
                                    </button>
                                    {hasChildren && (
                                        <button
                                            type='button'
                                            className='button stroke red uvr-mini-btn'
                                            onClick={() => {
                                                onDeleteFeature(node.id, {
                                                    childStrategy: 'cascade',
                                                    preserveBricks: true
                                                })
                                                setDeleteConfirmId(null)
                                            }}
                                        >
                                            Delete with Nested
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {isStructureEditable && addChildForId === node.id && renderAddChildForm(node.id)}

                    {hasChildren && !isCollapsed && (
                        <div className='uvr-ft-children-wrap'>
                            {node.nature === 'abstract' && (node.groupLogic === 'xor' || node.groupLogic === 'or') && (
                                <div className={`uvr-ft-gate-bar gate-${node.groupLogic}`}>
                                    <svg className='uvr-ft-gate-svg' viewBox='0 0 32 20' aria-hidden='true'>
                                        <path d='M 8 0 L 8 6 M 8 6 L 2 18 M 8 6 L 14 18' className='uvr-ft-gate-stem'/>
                                        {node.groupLogic === 'xor' ? (
                                            <path d='M 4 14 Q 8 10 12 14' className='uvr-ft-gate-arc is-xor'/>
                                        ) : (
                                            <path d='M 3 15 Q 8 9 13 15 Z' className='uvr-ft-gate-arc is-or'/>
                                        )}
                                    </svg>
                                    <span className='uvr-ft-gate-label'>
                                        {node.groupLogic === 'xor' ? 'Pick 1 option' : 'Pick 1 or more'}
                                    </span>
                                </div>
                            )}
                            <div className='uvr-ft-children'>
                                {children.map(child => renderBranch(child))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        )
    }

    return (
        <div className='uvr-ft-graph'>
            <div className='uvr-ft-canvas' ref={canvasRef}>
                {isStructureEditable && draggedFeatureId && onReparentFeature && (
                    <div
                        className={`uvr-ft-root-dropzone ${dropTargetId === 'root' ? 'is-active' : ''}`}
                        onDragOver={event => {
                            event.preventDefault()
                            event.dataTransfer.dropEffect = 'move'
                            setDropTargetId('root')
                            setDropTargetKind('feature')
                        }}
                        onDragLeave={() => {
                            if (dropTargetId === 'root') {
                                setDropTargetId(null)
                                setDropTargetKind(null)
                            }
                        }}
                        onDrop={event => {
                            const featurePayload = event.dataTransfer?.getData(UVR_FEATURE_DRAG_MIME) || draggedFeatureId
                            if (featurePayload) {
                                event.preventDefault()
                                onReparentFeature(featurePayload, null)
                            }
                            setDraggedFeatureId(null)
                            setDropTargetId(null)
                            setDropTargetKind(null)
                        }}
                    >
                        Drop here to move choice to top level
                    </div>
                )}

                <div className='uvr-ft-nodes'>
                    {treeRoots.map(root => renderBranch(root))}
                </div>

                {arcSegments.length > 0 && svgSize.width > 0 && svgSize.height > 0 && (
                    <svg
                        className='uvr-ft-arcs-svg'
                        viewBox={`0 0 ${svgSize.width} ${svgSize.height}`}
                        aria-hidden='true'
                    >
                        {arcSegments.map(arc => {
                            const startX = Math.max(24, svgSize.width - 28)
                            const swing = 10 + arc.lane * 6
                            const ctrlX = Math.min(svgSize.width - 3, startX + swing)
                            const path = `M ${startX} ${arc.y1} C ${ctrlX} ${arc.y1}, ${ctrlX} ${arc.y2}, ${startX} ${arc.y2}`
                            const midY = (arc.y1 + arc.y2) / 2
                            return (
                                <g key={arc.id} className={`uvr-ft-arc ${arc.kind === 'REQ' ? 'is-req' : 'is-excl'}`}>
                                    <path d={path}/>
                                    <circle cx={startX} cy={arc.y1} r='3'/>
                                    <circle cx={startX} cy={arc.y2} r='3.5'/>
                                    <title>{arc.label}</title>
                                    <text x={ctrlX - 2} y={midY} textAnchor='end' className='uvr-ft-arc-tag'>
                                        {arc.kind === 'REQ' ? 'Needs' : 'No mix'}
                                    </text>
                                </g>
                            )
                        })}
                    </svg>
                )}
            </div>

            {isStructureEditable && addChildForId === '__root__' && renderAddChildForm(null)}
            {isStructureEditable && addChildForId !== '__root__' && onAddChildFeature && (
                <button
                    type='button'
                    className='button stroke gray uvr-ft-add-root-btn'
                    onClick={() => openAddChild(null)}
                >
                    <AddIcon/>
                    <span>Add Top-Level Choice</span>
                </button>
            )}
        </div>
    )
}
