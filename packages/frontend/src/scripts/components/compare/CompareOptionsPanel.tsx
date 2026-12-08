import * as React from 'react'
import { useEffect, useMemo, useState } from 'react'

import { canonicalizeUvrId } from 'productboard-ldraw'

import {
    CompareOptionGroup,
    CompareOptionNode,
    OptionChangeMap,
    OptionChangeStatus
} from '../../functions/compareVariants'
import { humanizeUvrIdentifier, humanizeUvrViolation } from '../../functions/plainLabels'
import { applyConstraintAutoFixSelection, sameFeatureSet } from '../../functions/uvrStudioHelpers'
import { UseCompareSelectionResult } from '../../hooks/useCompareSelection'
import {
    ChevronDownIcon,
    ChevronRightIcon,
    CloseIcon,
    ConflictIcon,
    InfoIcon,
    VariantsIcon
} from '../icons/EditorIcons'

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

function groupHasChangesOrUnreachable(
    group: CompareOptionGroup,
    changeMap: OptionChangeMap,
    unreachableIds: ReadonlySet<string>
): boolean {
    const visitNode = (node: CompareOptionNode): boolean => {
        const status = changeMap[node.id]
        if ((status && status !== 'same') || unreachableIds.has(node.id)) {
            return true
        }
        if (node.subGroups.some(sub => groupHasChangesOrUnreachable(sub, changeMap, unreachableIds))) {
            return true
        }
        return node.children.some(child => visitNode(child))
    }

    const groupStatus = changeMap[group.id]
    if ((groupStatus && groupStatus !== 'same') || unreachableIds.has(group.id)) {
        return true
    }
    return group.options.some(opt => visitNode(opt))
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
        const parentVisited = new Set<string>()
        const activateParents = (featureId: string) => {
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
                    activateParents(parentId)
                }
            }
        }
        for (const fid of Array.from(active)) {
            activateParents(fid)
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

    const renderOptionNode = (
        opt: CompareOptionNode,
        parentGroupKind: CompareOptionGroup['kind'],
        radioGroupName: string
    ): React.ReactNode => {
        const isChecked = activeFeatureSet.has(opt.id)
        const isUnreachable = unreachableIdSet.has(opt.id)
        const optStatus = changeMap[opt.id]
        const hasStatusChange = Boolean(optStatus && optStatus !== 'same')

        if (!opt.selectable && opt.nature === 'abstract' && opt.subGroups.length === 0 && opt.children.length > 0) {
            const nestedGroup: CompareOptionGroup = {
                id: opt.id,
                label: opt.label,
                kind: resolveNestedNodeGroupKind(opt),
                presence: opt.presence,
                featurePresence: opt.featurePresence,
                options: opt.children
            }
            return (
                <div key={opt.id} className='compare-options-nested-group'>
                    {renderOptionGroup(nestedGroup, true)}
                </div>
            )
        }

        const hasSubGroups = opt.subGroups.length > 0
        const hasSubtreeActivity = hasSubGroups && opt.subGroups.some(sub =>
            groupHasChangesOrUnreachable(sub, changeMap, unreachableIdSet)
        )
        const shouldAutoExpand = hasSubGroups && (isChecked || hasSubtreeActivity)
        const isSubExpanded = expandedOverrides[opt.id] ?? shouldAutoExpand

        const rowClasses = [
            'compare-options-item',
            isChecked ? 'is-selected' : '',
            hasStatusChange ? 'has-change' : '',
            isUnreachable ? 'is-unreachable' : '',
            !opt.selectable ? 'is-mandatory' : ''
        ].filter(Boolean).join(' ')

        return (
            <div key={opt.id} className='compare-options-node'>
                <div className={rowClasses}>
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
                            <span className='compare-options-item-label'>{opt.label}</span>
                        </label>
                    ) : (
                        <div className='compare-options-static-label'>
                            <span className='compare-options-item-label'>{opt.label}</span>
                            <span className='compare-options-always-included'>Always included</span>
                        </div>
                    )}
                    <div className='compare-options-item-meta'>
                        {renderConcreteChangeBadge(optStatus, labelA, labelB)}
                        {hasSubGroups && (
                            <button
                                type='button'
                                className='compare-options-expand-btn'
                                aria-expanded={isSubExpanded}
                                aria-label={isSubExpanded ? `Hide sub-options for ${opt.label}` : `Show sub-options for ${opt.label}`}
                                onClick={() => {
                                    setExpandedOverrides(prev => ({
                                        ...prev,
                                        [opt.id]: !isSubExpanded
                                    }))
                                }}
                            >
                                {isSubExpanded ? <ChevronDownIcon/> : <ChevronRightIcon/>}
                            </button>
                        )}
                    </div>
                </div>
                {hasSubGroups && isSubExpanded && (
                    <div className='compare-options-subgroups'>
                        {opt.subGroups.map(subGroup => renderOptionGroup(subGroup, true))}
                    </div>
                )}
            </div>
        )
    }

    const renderOptionGroup = (group: CompareOptionGroup, isSubGroup = false): React.ReactNode => {
        const isRadioGroup = group.kind === 'xor'
        const isSingleConcreteRoot = !isSubGroup && group.options.length === 1 && group.options[0].id === group.id
        const isSyntheticChildrenGroup = isSubGroup && group.id.endsWith('__children')
        const groupStatus = changeMap[group.id]
        const showAbstractDot = !isSingleConcreteRoot && !isSyntheticChildrenGroup && Boolean(groupStatus && groupStatus !== 'same')
        const showHeader = !isSingleConcreteRoot && !isSyntheticChildrenGroup

        const groupClasses = [
            'compare-options-group',
            `kind-${group.kind}`,
            isSubGroup ? 'is-subgroup' : ''
        ].filter(Boolean).join(' ')

        const radioGroupName = `compare-option-xor-${group.id}`

        return (
            <div
                key={group.id}
                className={groupClasses}
                role={isRadioGroup ? 'radiogroup' : 'group'}
                aria-label={group.label}
            >
                {showHeader && (
                    <div className='compare-options-group-header'>
                        <span className='compare-options-group-title'>{group.label}</span>
                        {showAbstractDot && (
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
                <div className='compare-options-group-items'>
                    {group.options.map(opt => renderOptionNode(opt, group.kind, radioGroupName))}
                </div>
            </div>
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

                <div className='compare-options-groups' role='region' aria-label='Options'>
                    {optionTree.groups.length === 0 ? (
                        <p className='compare-options-empty'>No selectable options in these models.</p>
                    ) : (
                        optionTree.groups.map(group => renderOptionGroup(group, false))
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
