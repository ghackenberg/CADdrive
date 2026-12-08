import * as React from 'react'
import { useEffect, useMemo, useState } from 'react'

import { canonicalizeUvrId } from 'productboard-ldraw'

import {
    CompareOptionGroup,
    CompareOptionNode,
    OptionChangeMap,
    OptionChangeStatus
} from '../../functions/compareVariants'
import { ModelGraphNodeKind } from '../../functions/modelNodeKind'
import { humanizeUvrIdentifier, humanizeUvrViolation } from '../../functions/plainLabels'
import { applyConstraintAutoFixSelection, sameFeatureSet } from '../../functions/uvrStudioHelpers'
import { UseCompareSelectionResult } from '../../hooks/useCompareSelection'
import {
    ChevronRightIcon,
    CloseIcon,
    ConflictIcon,
    InfoIcon,
    VariantsIcon
} from '../icons/EditorIcons'
import {
    ModelNodeTypeIcon,
    ModelTreeNodeShell,
    ModelTreeToggleButton
} from '../widgets/ModelTreePrimitives'

export type CompareOptionsSelection = Pick<
    UseCompareSelectionResult,
    | 'mode'
    | 'optionTree'
    | 'changeMap'
    | 'unionUvr'
    | 'configurations'
    | 'selectedFeatureIds'
    | 'matchingVariantId'
    | 'unreachableChanges'
    | 'violations'
    | 'resetNotice'
    | 'setMode'
    | 'selectVariant'
    | 'setSelectedFeatures'
    | 'toggleOption'
    | 'nextUnreachableChange'
    | 'resetToChangesFirst'
    | 'dismissResetNotice'
>

export interface CompareOptionsPanelProps {
    labelA: string
    labelB: string
    hasOptionsA: boolean
    hasOptionsB: boolean
    selection: CompareOptionsSelection
    className?: string
}

function getCanonicalId(rawId: string): string {
    return canonicalizeUvrId(rawId) || rawId
}

function nodeHasChangesOrUnreachable(
    node: CompareOptionNode,
    changeMap: OptionChangeMap,
    unreachableIds: ReadonlySet<string>,
    visited = new Set<string>()
): boolean {
    if (visited.has(node.id)) {
        return false
    }
    visited.add(node.id)
    const status = changeMap[node.id]
    if ((status && status !== 'same') || unreachableIds.has(node.id)) {
        return true
    }
    if (node.children.some(child => nodeHasChangesOrUnreachable(child, changeMap, unreachableIds, visited))) {
        return true
    }
    return node.subGroups.some(sub => groupHasChangesOrUnreachable(sub, changeMap, unreachableIds))
}

function groupHasChangesOrUnreachable(
    group: CompareOptionGroup,
    changeMap: OptionChangeMap,
    unreachableIds: ReadonlySet<string>
): boolean {
    const groupStatus = changeMap[group.id]
    if ((groupStatus && groupStatus !== 'same') || unreachableIds.has(group.id)) {
        return true
    }
    return group.options.some(opt => nodeHasChangesOrUnreachable(opt, changeMap, unreachableIds))
}

function resolveGroupIconKind(group: CompareOptionGroup): ModelGraphNodeKind {
    if (group.isBasicParts) {
        return 'group'
    }
    if (group.kind === 'xor') {
        return 'choice-xor'
    }
    if (group.kind === 'or') {
        return 'choice-or'
    }
    if (group.kind === 'optional') {
        return 'choice-optional'
    }
    return 'choice-mandatory'
}

function resolveNodeIconKind(
    node: CompareOptionNode,
    parentGroupKind: CompareOptionGroup['kind']
): { kind: ModelGraphNodeKind; className?: string } {
    if (node.isBasicParts) {
        return { kind: 'group' }
    }
    const parentChoiceClass = parentGroupKind === 'xor'
        ? 'is-xor-option'
        : parentGroupKind === 'or'
            ? 'is-or-option'
            : undefined
    if (node.nature === 'abstract') {
        if (node.groupLogic === 'xor') {
            return { kind: 'choice-xor', className: parentChoiceClass }
        }
        if (node.groupLogic === 'or') {
            return { kind: 'choice-or', className: parentChoiceClass }
        }
        if (parentChoiceClass) {
            return { kind: 'choice', className: parentChoiceClass }
        }
        return {
            kind: node.featurePresence === 'optional' ? 'choice-optional' : 'choice-mandatory'
        }
    }
    if (parentChoiceClass) {
        return { kind: 'choice', className: parentChoiceClass }
    }
    return {
        kind: node.featurePresence === 'optional' ? 'choice-optional' : 'choice-mandatory'
    }
}

function renderConcreteChangeBadge(
    status: OptionChangeStatus | undefined,
    labelA: string,
    labelB: string
): React.ReactNode {
    if (!status || status === 'same') {
        return null
    }
    if (status === 'changed') {
        return <span className='compare-options-change-badge is-changed'>● Changed</span>
    }
    if (status === 'only-a') {
        return <span className='compare-options-change-badge is-only-a'>Only in {labelA}</span>
    }
    return <span className='compare-options-change-badge is-only-b'>Only in {labelB}</span>
}

function resolveNestedNodeGroupKind(node: CompareOptionNode): CompareOptionGroup['kind'] {
    if (node.groupLogic === 'xor') {
        return 'xor'
    }
    if (node.groupLogic === 'or') {
        return 'or'
    }
    if (node.featurePresence === 'optional') {
        return 'optional'
    }
    return 'mandatory'
}

export const CompareOptionsPanel: React.FC<CompareOptionsPanelProps> = ({
    labelA,
    labelB,
    hasOptionsA,
    hasOptionsB,
    selection,
    className
}) => {
    const {
        mode,
        optionTree,
        changeMap,
        unionUvr,
        configurations,
        selectedFeatureIds,
        matchingVariantId,
        unreachableChanges,
        violations,
        resetNotice,
        setMode,
        selectVariant,
        setSelectedFeatures,
        toggleOption,
        nextUnreachableChange,
        resetToChangesFirst,
        dismissResetNotice
    } = selection

    const [expandedOverrides, setExpandedOverrides] = useState<Record<string, boolean>>({})

    useEffect(() => {
        setExpandedOverrides({})
    }, [optionTree])

    const featureById = useMemo(
        () => new Map(Object.entries(unionUvr.features)),
        [unionUvr.features]
    )

    const unreachableIdSet = useMemo(
        () => new Set(unreachableChanges.map(item => getCanonicalId(item.featureId))),
        [unreachableChanges]
    )

    const activeFeatureSet = useMemo(() => {
        if (mode === 'all' || mode === 'collage') {
            return new Set<string>()
        }
        const normalizedIds = Array.from(
            new Set(selectedFeatureIds.map(id => getCanonicalId(id)).filter(Boolean))
        )
        const active = new Set<string>(normalizedIds)
        const visited = new Set<string>()
        const activateMandatoryFrom = (featureId: string) => {
            if (visited.has(featureId)) {
                return
            }
            const node = unionUvr.features[featureId]
            if (!node) {
                return
            }
            visited.add(featureId)
            active.add(featureId)
            for (const rawChildId of node.childFeatureIds) {
                const childId = getCanonicalId(rawChildId)
                const child = unionUvr.features[childId]
                if (child && child.presence === 'mandatory') {
                    activateMandatoryFrom(childId)
                }
            }
        }
        for (const rootId of unionUvr.rootFeatureIds) {
            const canonRootId = getCanonicalId(rootId)
            const rootNode = unionUvr.features[canonRootId]
            if (rootNode && rootNode.presence === 'mandatory') {
                activateMandatoryFrom(canonRootId)
            }
        }
        const activateParents = (featureId: string, parentVisited: Set<string>) => {
            if (parentVisited.has(featureId)) {
                return
            }
            parentVisited.add(featureId)
            const node = unionUvr.features[featureId]
            if (!node) {
                return
            }
            for (const rawParentId of node.parentIds) {
                const parentId = getCanonicalId(rawParentId)
                if (unionUvr.features[parentId]) {
                    active.add(parentId)
                    activateParents(parentId, parentVisited)
                }
            }
        }
        const maxPasses = Math.max(1, Object.keys(unionUvr.features).length)
        for (let pass = 0; pass < maxPasses; pass++) {
            const sizeBefore = active.size
            const parentVisited = new Set<string>()
            for (const fid of Array.from(active)) {
                activateParents(fid, parentVisited)
            }
            for (const fid of Array.from(active)) {
                const node = unionUvr.features[fid]
                if (!node) {
                    continue
                }
                for (const rawChildId of node.childFeatureIds) {
                    const childId = getCanonicalId(rawChildId)
                    const child = unionUvr.features[childId]
                    if (child && child.presence === 'mandatory' && !active.has(childId)) {
                        activateMandatoryFrom(childId)
                    }
                }
            }
            if (active.size === sizeBefore) {
                break
            }
        }
        return active
    }, [mode, selectedFeatureIds, unionUvr.features, unionUvr.rootFeatureIds])

    const singleSidedNotice = useMemo(() => {
        if (hasOptionsA === hasOptionsB) {
            return null
        }
        return hasOptionsA
            ? `Only ${labelA} has options.`
            : `Only ${labelB} has options.`
    }, [hasOptionsA, hasOptionsB, labelA, labelB])

    const matchingConfig = useMemo(() => {
        if (!matchingVariantId) {
            return undefined
        }
        const canonMatch = getCanonicalId(matchingVariantId)
        return configurations.find(cfg => getCanonicalId(cfg.id) === canonMatch)
    }, [configurations, matchingVariantId])

    const matchingVariantLabel = useMemo(() => {
        if (!matchingVariantId) {
            return null
        }
        if (matchingConfig) {
            return humanizeUvrIdentifier(matchingConfig.name) || matchingConfig.name
        }
        return humanizeUvrIdentifier(matchingVariantId) || matchingVariantId
    }, [matchingConfig, matchingVariantId])

    const selectedVariantSelectValue = useMemo(() => {
        if (mode !== 'variant' || configurations.length === 0) {
            return ''
        }
        if (matchingConfig) {
            return getCanonicalId(matchingConfig.id)
        }
        return ''
    }, [configurations.length, matchingConfig, mode])

    const renderTreeNode = (
        opt: CompareOptionNode,
        parentGroupKind: CompareOptionGroup['kind'],
        radioGroupName: string,
        parentInactive: boolean
    ): React.ReactNode => {
        const hasChildren = opt.children.length > 0
        const isChecked = activeFeatureSet.has(opt.id)
        const isUnreachable = unreachableIdSet.has(opt.id)
        const optStatus = changeMap[opt.id]
        const hasStatusChange = Boolean(optStatus && optStatus !== 'same')
        const hasDescendantActivity = hasChildren && opt.children.some(child =>
            nodeHasChangesOrUnreachable(child, changeMap, unreachableIdSet)
        )
        const isNonSelectableAbstractContainer = opt.nature === 'abstract' && !opt.selectable && hasChildren
        const hasExplicitSelection = mode === 'options' || mode === 'variant' || mode === 'changes-first'
        const isInactiveSelection = !opt.isBasicParts && hasExplicitSelection && opt.selectable && !isChecked
        const isVariantInactive = !isChecked && (isInactiveSelection || parentInactive)

        const shouldAutoExpand = isNonSelectableAbstractContainer
            ? true
            : hasChildren && (isChecked || hasDescendantActivity)
        const isExpanded = expandedOverrides[opt.id] ?? shouldAutoExpand

        const iconMeta = resolveNodeIconKind(opt, parentGroupKind)
        const nodeGroupKind = resolveNestedNodeGroupKind(opt)
        const childRadioGroupName = `compare-option-xor-${opt.id}`

        const showConcreteBadge = (opt.nature === 'concrete' || Boolean(opt.isBasicParts)) && hasStatusChange
        const showGroupDot = isNonSelectableAbstractContainer
            ? (hasStatusChange || hasDescendantActivity)
            : !showConcreteBadge && (hasDescendantActivity || (opt.nature === 'abstract' && hasStatusChange))
        const showAlwaysIncluded = !opt.selectable && (!hasChildren || opt.groupLogic === 'none')

        const rowClasses = [
            'compare-options-row',
            'compare-options-item',
            isNonSelectableAbstractContainer ? 'is-group-header' : '',
            isChecked ? 'is-selected' : '',
            hasStatusChange && !isNonSelectableAbstractContainer ? 'has-change' : '',
            hasDescendantActivity && !showConcreteBadge ? 'has-subtree-change' : '',
            isUnreachable ? 'is-unreachable' : '',
            showAlwaysIncluded ? 'is-mandatory' : '',
            isVariantInactive ? 'is-variant-inactive' : ''
        ].filter(Boolean).join(' ')

        return (
            <ModelTreeNodeShell
                nodeClassName='compare-options-node'
                rowWrapClassName='compare-options-row-wrap'
                rowClassName={rowClasses}
                rowContent={(
                    <>
                        {hasChildren && (
                            <ModelTreeToggleButton
                                expanded={isExpanded}
                                label={opt.label}
                                className='compare-options-toggle-btn'
                                onClick={event => {
                                    event.stopPropagation()
                                    setExpandedOverrides(prev => ({
                                        ...prev,
                                        [opt.id]: !isExpanded
                                    }))
                                }}
                            />
                        )}
                        {opt.selectable ? (
                            <label className='compare-options-control-label'>
                                {parentGroupKind === 'xor' ? (
                                    <input
                                        type='radio'
                                        className='compare-options-input'
                                        name={radioGroupName}
                                        value={opt.id}
                                        checked={isChecked}
                                        aria-checked={isChecked}
                                        aria-label={opt.label}
                                        onChange={() => toggleOption(opt.id)}
                                    />
                                ) : (
                                    <input
                                        type='checkbox'
                                        className='compare-options-input'
                                        checked={isChecked}
                                        aria-checked={isChecked}
                                        aria-label={opt.label}
                                        onChange={() => toggleOption(opt.id)}
                                    />
                                )}
                                <ModelNodeTypeIcon
                                    kind={iconMeta.kind}
                                    className={['compare-options-type-icon', iconMeta.className || ''].filter(Boolean).join(' ')}
                                />
                                <span className='compare-options-item-label'>{opt.label}</span>
                            </label>
                        ) : (
                            <div className='compare-options-static-label'>
                                <ModelNodeTypeIcon
                                    kind={iconMeta.kind}
                                    className={['compare-options-type-icon', iconMeta.className || ''].filter(Boolean).join(' ')}
                                />
                                <span className={isNonSelectableAbstractContainer ? 'compare-options-group-title' : 'compare-options-item-label'}>
                                    {opt.label}
                                </span>
                                {showAlwaysIncluded && (
                                    <span className='compare-options-always-included'>Always included</span>
                                )}
                            </div>
                        )}
                        {(showConcreteBadge || showGroupDot) && (
                            <div className='compare-options-item-meta'>
                                {showConcreteBadge && renderConcreteChangeBadge(optStatus, labelA, labelB)}
                                {showGroupDot && (
                                    <span
                                        className='compare-options-group-dot'
                                        aria-label='Contains changes'
                                        title='Contains changes'
                                    >
                                        ●
                                    </span>
                                )}
                            </div>
                        )}
                    </>
                )}
            >
                {hasChildren && isExpanded && (
                    <ul
                        className='model-tree-list compare-options-sublist'
                        role={nodeGroupKind === 'xor' ? 'radiogroup' : 'group'}
                        aria-label={opt.label}
                    >
                        {opt.children.map(child => (
                            <li key={child.id}>
                                {renderTreeNode(child, nodeGroupKind, childRadioGroupName, isVariantInactive)}
                            </li>
                        ))}
                    </ul>
                )}
            </ModelTreeNodeShell>
        )
    }

    const renderOptionGroup = (group: CompareOptionGroup): React.ReactNode => {
        const isSingleRootNode = group.options.length === 1 && group.options[0].id === group.id
        const radioGroupName = `compare-option-xor-${group.id}`

        if (isSingleRootNode) {
            return (
                <li key={group.id}>
                    {renderTreeNode(group.options[0], group.kind, radioGroupName, false)}
                </li>
            )
        }

        const isRadioGroup = group.kind === 'xor'
        const groupStatus = changeMap[group.id]
        const hasGroupChange = Boolean(groupStatus && groupStatus !== 'same')
            || groupHasChangesOrUnreachable(group, changeMap, unreachableIdSet)
        const isExpanded = expandedOverrides[group.id] ?? true
        const isGroupChecked = activeFeatureSet.has(group.id)
        const groupClasses = [
            'compare-options-row',
            'compare-options-item',
            'is-group-header',
            `kind-${group.kind}`,
            isGroupChecked ? 'is-selected' : '',
            hasGroupChange ? 'has-subtree-change' : ''
        ].filter(Boolean).join(' ')

        return (
            <li key={group.id}>
                <ModelTreeNodeShell
                    nodeClassName='compare-options-node compare-options-group-node'
                    rowWrapClassName='compare-options-row-wrap'
                    rowClassName={groupClasses}
                    rowContent={(
                        <>
                            {group.options.length > 0 && (
                                <ModelTreeToggleButton
                                    expanded={isExpanded}
                                    label={group.label}
                                    className='compare-options-toggle-btn'
                                    onClick={event => {
                                        event.stopPropagation()
                                        setExpandedOverrides(prev => ({
                                            ...prev,
                                            [group.id]: !isExpanded
                                        }))
                                    }}
                                />
                            )}
                            <div className='compare-options-static-label'>
                                <ModelNodeTypeIcon
                                    kind={resolveGroupIconKind(group)}
                                    className='compare-options-type-icon'
                                />
                                <span className='compare-options-group-title'>{group.label}</span>
                            </div>
                            {hasGroupChange && (
                                <div className='compare-options-item-meta'>
                                    <span
                                        className='compare-options-group-dot'
                                        aria-label='Contains changes'
                                        title='Contains changes'
                                    >
                                        ●
                                    </span>
                                </div>
                            )}
                        </>
                    )}
                >
                    {isExpanded && group.options.length > 0 && (
                        <ul
                            className='model-tree-list compare-options-sublist'
                            role={isRadioGroup ? 'radiogroup' : 'group'}
                            aria-label={group.label}
                        >
                            {group.options.map(opt => (
                                <li key={opt.id}>
                                    {renderTreeNode(opt, group.kind, radioGroupName, false)}
                                </li>
                            ))}
                        </ul>
                    )}
                </ModelTreeNodeShell>
            </li>
        )
    }

    const unreachableCount = unreachableChanges.length
    const hasConfigurations = configurations.length > 0
    const canShowCollage = configurations.length >= 2

    const footerStatusText = matchingVariantLabel
        ? `Matches saved variant: ${matchingVariantLabel}`
        : mode === 'options'
            ? 'Custom mix'
            : mode === 'changes-first'
                ? 'Showing changed options'
                : mode === 'all'
                    ? 'Showing all parts'
                    : 'Showing all saved variants'

    const rootClassName = ['compare-options-panel', className].filter(Boolean).join(' ')

    return (
        <div className={rootClassName}>
            <div className='compare-options-body'>
                {singleSidedNotice && (
                    <div className='compare-options-single-side-notice' role='note'>
                        <InfoIcon/>
                        <span>{singleSidedNotice}</span>
                    </div>
                )}

                {resetNotice && (
                    <div className='compare-options-reset-banner' role='status' aria-live='polite'>
                        <InfoIcon/>
                        <span className='compare-options-reset-text'>{resetNotice}</span>
                        <button
                            type='button'
                            className='compare-options-reset-dismiss'
                            aria-label='Dismiss notice'
                            onClick={() => dismissResetNotice()}
                        >
                            <CloseIcon/>
                        </button>
                    </div>
                )}

                <div className='compare-options-section'>
                    <div className='compare-options-section-heading'>Show</div>
                    <div className='compare-options-modes' role='radiogroup' aria-label='Show options'>
                        <label className={`compare-options-mode-option${mode === 'changes-first' ? ' is-active' : ''}`}>
                            <input
                                type='radio'
                                name='compare-show-mode'
                                value='changes-first'
                                checked={mode === 'changes-first'}
                                aria-checked={mode === 'changes-first'}
                                onChange={() => setMode('changes-first')}
                            />
                            <span className='compare-options-mode-text'>Changes first</span>
                            <span className='compare-options-default-badge'>Default</span>
                        </label>

                        <div
                            className={[
                                'compare-options-mode-variant-wrap',
                                mode === 'variant' ? 'is-active' : '',
                                !hasConfigurations ? 'is-disabled' : ''
                            ].filter(Boolean).join(' ')}
                        >
                            <label className='compare-options-mode-option'>
                                <input
                                    type='radio'
                                    name='compare-show-mode'
                                    value='variant'
                                    checked={mode === 'variant'}
                                    aria-checked={mode === 'variant'}
                                    disabled={!hasConfigurations}
                                    onChange={() => setMode('variant')}
                                />
                                <span className='compare-options-mode-text'>Saved variant</span>
                            </label>
                            <div className='compare-options-variant-select-wrap'>
                                <span className='compare-options-variant-select-icon' aria-hidden='true'>
                                    <VariantsIcon/>
                                </span>
                                <select
                                    className='app-toolbar-select compare-options-variant-select'
                                    aria-label='Saved variant'
                                    disabled={!hasConfigurations}
                                    value={selectedVariantSelectValue}
                                    onChange={event => {
                                        const nextId = event.currentTarget.value
                                        if (nextId) {
                                            selectVariant(nextId)
                                        }
                                    }}
                                >
                                    {!hasConfigurations ? (
                                        <option value=''>No saved variants</option>
                                    ) : (
                                        <>
                                            {mode !== 'variant' && (
                                                <option value='' disabled>
                                                    Choose a saved variant
                                                </option>
                                            )}
                                            {configurations.map(cfg => {
                                                const cfgId = getCanonicalId(cfg.id)
                                                const label = humanizeUvrIdentifier(cfg.name) || cfg.name
                                                const hasVariantChange = cfg.requiredFeatures.some(fid => {
                                                    const status = changeMap[getCanonicalId(fid)]
                                                    return Boolean(status && status !== 'same')
                                                })
                                                return (
                                                    <option key={cfgId} value={cfgId}>
                                                        {hasVariantChange ? `${label} ●` : label}
                                                    </option>
                                                )
                                            })}
                                        </>
                                    )}
                                </select>
                            </div>
                        </div>

                        <div className='compare-options-mode-all-wrap'>
                            <label className={`compare-options-mode-option${mode === 'all' ? ' is-active' : ''}`}>
                                <input
                                    type='radio'
                                    name='compare-show-mode'
                                    value='all'
                                    checked={mode === 'all'}
                                    aria-checked={mode === 'all'}
                                    onChange={() => setMode('all')}
                                />
                                <span className='compare-options-mode-text'>Everything (all parts at once)</span>
                            </label>
                            {mode === 'all' && (
                                <div className='compare-options-overlap-warning' role='note'>
                                    <ConflictIcon/>
                                    <span>Alternative options are shown at the same time and may overlap in 3D.</span>
                                </div>
                            )}
                        </div>

                        <label
                            className={[
                                'compare-options-mode-option',
                                mode === 'collage' ? 'is-active' : '',
                                !canShowCollage ? 'is-disabled' : ''
                            ].filter(Boolean).join(' ')}
                            title={!canShowCollage ? 'Needs at least 2 saved variants' : undefined}
                        >
                            <input
                                type='radio'
                                name='compare-show-mode'
                                value='collage'
                                checked={mode === 'collage'}
                                aria-checked={mode === 'collage'}
                                disabled={!canShowCollage}
                                onChange={() => setMode('collage')}
                            />
                            <span className='compare-options-mode-text'>All saved variants side by side</span>
                        </label>
                    </div>
                </div>

                {unreachableCount > 0 && (
                    <div className='compare-options-next-banner' role='status' aria-live='polite'>
                        <span className='compare-options-next-text'>
                            {unreachableCount === 1
                                ? '1 change in other choices'
                                : `${unreachableCount} changes in other choices`}
                        </span>
                        <button
                            type='button'
                            className='compare-options-next-btn'
                            onClick={() => nextUnreachableChange()}
                        >
                            <span>Next</span>
                            <ChevronRightIcon/>
                        </button>
                    </div>
                )}

                {violations.length > 0 && (
                    <div className='compare-options-violations' role='alert'>
                        <ul className='compare-options-violation-list'>
                            {violations.map((violation, idx) => {
                                const plain = humanizeUvrViolation(violation, featureById)
                                const hasAutoFix = Boolean(
                                    (plain.selectFeatureIds && plain.selectFeatureIds.length > 0) ||
                                    (plain.deselectFeatureIds && plain.deselectFeatureIds.length > 0)
                                )
                                const fixedIds = hasAutoFix
                                    ? applyConstraintAutoFixSelection(selectedFeatureIds, plain, unionUvr)
                                    : null
                                const canApplyFix = Boolean(fixedIds && !sameFeatureSet(fixedIds, selectedFeatureIds))

                                return (
                                    <li
                                        key={`${violation.kind}-${violation.sourceFeatureId || ''}-${idx}`}
                                        className='compare-options-violation-item'
                                    >
                                        <div className='compare-options-violation-copy'>
                                            <span className='compare-options-violation-headline'>
                                                <ConflictIcon/>
                                                <span>{plain.headline}</span>
                                            </span>
                                            {plain.detail && (
                                                <span className='compare-options-violation-detail'>{plain.detail}</span>
                                            )}
                                        </div>
                                        {canApplyFix && fixedIds && (
                                            <button
                                                type='button'
                                                className='compare-options-fix-btn'
                                                onClick={() => setSelectedFeatures(fixedIds)}
                                            >
                                                {plain.fixLabel || 'Fix it'}
                                            </button>
                                        )}
                                    </li>
                                )
                            })}
                        </ul>
                    </div>
                )}

                <div className='compare-options-groups model-tree' role='region' aria-label='Options'>
                    {optionTree.groups.length === 0 ? (
                        <p className='compare-options-empty'>No selectable options in these models.</p>
                    ) : (
                        <ul className='model-tree-list root compare-options-tree-list'>
                            {optionTree.groups.map(group => renderOptionGroup(group))}
                        </ul>
                    )}
                </div>
            </div>

            <div className='compare-options-footer'>
                <span className='compare-options-footer-status'>{footerStatusText}</span>
                <button
                    type='button'
                    className='compare-options-reset-btn'
                    disabled={mode === 'changes-first'}
                    title='Reset to Changes first'
                    onClick={() => resetToChangesFirst()}
                >
                    Reset
                </button>
            </div>
        </div>
    )
}
