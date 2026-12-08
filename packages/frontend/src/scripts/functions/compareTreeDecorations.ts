import * as React from 'react'

import { LineSegments, Mesh, Object3D } from 'three'

import { canonicalizeUvrId } from 'productboard-ldraw'

import { CompareSide } from './compareSync'
import { OptionChangeMap, OptionChangeStatus } from './compareVariants'
import { getRawNodeName, isGroupNode, resolveUvrTierInfo } from './modelNodeKind'
import {
    isIgnoredDiffObject,
    ModelTreeDiffNode,
    ModelTreeDiffResult,
    TreeDiffChangeKind,
    TreeDiffStatus
} from './modelTreeDiff'
import {
    ModelGraphRowDecoration,
    ModelGraphRowDecorationContext
} from '../components/widgets/ModelGraph'

export type { CompareSide }

export interface NamePathIndex {
    byObject: WeakMap<Object3D, string>
    byNamePath: Map<string, string>
    byIndexPath: Map<string, string>
}

export interface CompareTreeNodeDiff {
    status: TreeDiffStatus
    changes: TreeDiffChangeKind[]
    hasOwnChanges: boolean
    childDiffCount: number
    isOneSidedTop: boolean
    diffKey: string
    counterpartIndexPath?: string
    counterpartName?: string
}

export interface CompareFeatureDiffEntry {
    status: OptionChangeStatus
    onlyHere: boolean
}

export interface CompareRowDecoratorInput {
    side: CompareSide
    otherLabel: string
    treeIndex: NamePathIndex
    nodeDiffByNamePath: ReadonlyMap<string, CompareTreeNodeDiff>
    featureDiffById: ReadonlyMap<string, CompareFeatureDiffEntry>
    hiddenChangeFeatureIds: ReadonlySet<string>
    relocatedFeatureIds?: ReadonlySet<string>
    relocatedParentLabels?: ReadonlyMap<string, string>
}

export const COMPARE_CHANGE_LABELS: Record<TreeDiffChangeKind, string> = {
    moved: 'Moved',
    rotated: 'Rotated',
    scaled: 'Scaled',
    color: 'Color',
    geometry: 'Geometry',
    renamed: 'Renamed',
    type: 'Type'
}

function stripConstraintSuffix(rawName: string): string {
    return rawName.replace(/\s*\((?:EXCL|REQ):[^)]*\)/gi, '').trim()
}

function isLeafDatPartNode(node: Object3D, isRoot: boolean): boolean {
    if (isRoot || node.userData?.['isSubmodel']) {
        return false
    }
    const rawName = getRawNodeName(node) || node.name || ''
    return stripConstraintSuffix(rawName).toLowerCase().endsWith('.dat')
}

interface CollectedChildEntry {
    object: Object3D
    path: string
}

function collectTreeChildEntries(parent: Object3D, parentPath: string): CollectedChildEntry[] {
    const collected: CollectedChildEntry[] = []
    for (let index = 0; index < parent.children.length; index++) {
        const child = parent.children[index]
        if (isIgnoredDiffObject(child)) {
            continue
        }
        if (resolveUvrTierInfo(child, false).tier === 'configuration') {
            continue
        }
        const childPath = `${parentPath}-${index}`
        if (child.name) {
            collected.push({ object: child, path: childPath })
        } else if (!(child instanceof Mesh) && !(child instanceof LineSegments)) {
            collected.push(...collectTreeChildEntries(child, childPath))
        }
    }
    return collected
}

export function buildNamePathIndex(root: Object3D | undefined): NamePathIndex {
    const byObject = new WeakMap<Object3D, string>()
    const byNamePath = new Map<string, string>()
    const byIndexPath = new Map<string, string>()

    if (!root) {
        return { byObject, byNamePath, byIndexPath }
    }

    const visit = (node: Object3D, indexPath: string, namePath: string, isRoot: boolean): void => {
        byObject.set(node, namePath)
        byNamePath.set(namePath, indexPath)
        byIndexPath.set(indexPath, namePath)

        if (isLeafDatPartNode(node, isRoot) || !isGroupNode(node, isRoot)) {
            return
        }

        const childEntries = collectTreeChildEntries(node, indexPath)
        const occurrences = new Map<string, number>()

        for (const entry of childEntries) {
            const rawName = getRawNodeName(entry.object) || entry.object.name || ''
            const stripped = stripConstraintSuffix(rawName)
            const normalizedName = (stripped || rawName.trim()).toLowerCase()
            const occ = occurrences.get(normalizedName) ?? 0
            occurrences.set(normalizedName, occ + 1)

            const segment = `${normalizedName}#${occ}`
            const childNamePath = namePath ? `${namePath}/${segment}` : segment
            visit(entry.object, entry.path, childNamePath, false)
        }
    }

    visit(root, '0', '', true)
    return { byObject, byNamePath, byIndexPath }
}

export function buildTreeDiffByNamePath(
    diffResult: ModelTreeDiffResult | undefined,
    side: CompareSide,
    derivedIndex: NamePathIndex,
    otherDerivedIndex: NamePathIndex
): Map<string, CompareTreeNodeDiff> {
    const map = new Map<string, CompareTreeNodeDiff>()
    if (!diffResult) {
        return map
    }

    const visit = (node: ModelTreeDiffNode, parentWasOneSided: boolean): void => {
        const snap = side === 'a' ? node.snapshotA : node.snapshotB
        const otherSnap = side === 'a' ? node.snapshotB : node.snapshotA
        const isOneSided = node.status === 'only-a' || node.status === 'only-b'
        const isOneSidedTop = isOneSided && !parentWasOneSided

        if (snap) {
            const namePath = derivedIndex.byIndexPath.get(snap.path)
            if (namePath !== undefined) {
                let counterpartIndexPath = otherSnap?.path
                if (counterpartIndexPath !== undefined) {
                    const otherNamePath = otherDerivedIndex.byIndexPath.get(counterpartIndexPath)
                    if (otherNamePath !== undefined) {
                        counterpartIndexPath = otherDerivedIndex.byNamePath.get(otherNamePath) ?? counterpartIndexPath
                    }
                }

                const childDiffCount = node.hasChildChanges
                    ? node.children.reduce((sum, child) => sum + child.diffCounts.totalDiffs, 0)
                    : 0

                const counterpartName = otherSnap
                    ? (otherSnap.displayName || otherSnap.name || undefined)
                    : undefined

                map.set(namePath, {
                    status: node.status,
                    changes: node.changes,
                    hasOwnChanges: node.hasOwnChanges,
                    childDiffCount,
                    isOneSidedTop,
                    diffKey: node.key,
                    ...(counterpartIndexPath !== undefined ? { counterpartIndexPath } : {}),
                    ...(counterpartName !== undefined ? { counterpartName } : {})
                })
            }
        }

        const nextParentOneSided = parentWasOneSided || isOneSided
        for (const child of node.children) {
            visit(child, nextParentOneSided)
        }
    }

    visit(diffResult.root, false)
    return map
}

export function buildFeatureDiffById(
    changeMap: OptionChangeMap,
    side: CompareSide
): Map<string, CompareFeatureDiffEntry> {
    const map = new Map<string, CompareFeatureDiffEntry>()
    const ownOnlyStatus: OptionChangeStatus = side === 'a' ? 'only-a' : 'only-b'

    for (const [rawId, status] of Object.entries(changeMap)) {
        if (status === 'same') {
            continue
        }
        const canonicalId = canonicalizeUvrId(rawId) || rawId
        map.set(canonicalId, {
            status,
            onlyHere: status === ownOnlyStatus
        })
    }

    return map
}

function pushUnique(target: string[], value: string): void {
    if (value && !target.includes(value)) {
        target.push(value)
    }
}

export function makeCompareRowDecorator(
    input: CompareRowDecoratorInput
): (ctx: ModelGraphRowDecorationContext) => ModelGraphRowDecoration | undefined {
    const {
        side,
        otherLabel,
        treeIndex,
        nodeDiffByNamePath,
        featureDiffById,
        hiddenChangeFeatureIds,
        relocatedFeatureIds,
        relocatedParentLabels
    } = input
    const sideClass = side === 'a' ? 'is-side-a' : 'is-side-b'
    const ownOnlyStatus: TreeDiffStatus = side === 'a' ? 'only-a' : 'only-b'

    return (ctx: ModelGraphRowDecorationContext): ModelGraphRowDecoration | undefined => {
        if (ctx.isRoot) {
            return undefined
        }

        const namePath = treeIndex.byObject.get(ctx.object) ?? treeIndex.byIndexPath.get(ctx.path)
        const nodeDiff = namePath !== undefined ? nodeDiffByNamePath.get(namePath) : undefined
        const featureId = ctx.tierInfo.tier === 'feature' && ctx.tierInfo.canonicalId
            ? (canonicalizeUvrId(ctx.tierInfo.canonicalId) || ctx.tierInfo.canonicalId)
            : ''
        const featureDiff = featureId ? featureDiffById.get(featureId) : undefined
        const hasHiddenChange = Boolean(
            ctx.isVariantInactive && featureId && hiddenChangeFeatureIds.has(featureId)
        )
        const isRelocated = Boolean(featureId && relocatedFeatureIds?.has(featureId))

        const isNodeOnlyHere = Boolean(nodeDiff && nodeDiff.status === ownOnlyStatus)
        const hasNodeOwnChanges = Boolean(nodeDiff && nodeDiff.status === 'modified' && nodeDiff.hasOwnChanges)
        const hasNodeChildDiffs = Boolean(
            nodeDiff && !isNodeOnlyHere && nodeDiff.status === 'modified' && nodeDiff.childDiffCount > 0
        )
        const hasFeatureOnlyHere = Boolean(featureDiff?.onlyHere)
        const hasFeatureChanged = Boolean(
            featureDiff && !featureDiff.onlyHere && featureDiff.status === 'changed'
        )

        if (
            !isNodeOnlyHere
            && !hasNodeOwnChanges
            && !hasNodeChildDiffs
            && !hasFeatureOnlyHere
            && !hasFeatureChanged
            && !hasHiddenChange
            && !isRelocated
        ) {
            return undefined
        }

        const rowClasses: string[] = []
        const badges: React.ReactNode[] = []
        const titles: string[] = []

        if (isNodeOnlyHere && nodeDiff) {
            if (nodeDiff.isOneSidedTop) {
                const onlyHereTitle = `Not in ${otherLabel}`
                pushUnique(rowClasses, 'is-diff-only-here')
                pushUnique(rowClasses, sideClass)
                pushUnique(titles, onlyHereTitle)
                badges.push(
                    React.createElement(
                        'span',
                        {
                            key: 'only-here',
                            className: `compare-diff-badge only-here ${sideClass}`,
                            title: onlyHereTitle
                        },
                        'Only here'
                    )
                )
            } else {
                const onlyHereTitle = `Not in ${otherLabel}`
                pushUnique(rowClasses, 'is-diff-only-here-descendant')
                pushUnique(rowClasses, sideClass)
                pushUnique(titles, onlyHereTitle)
            }
        } else if (hasFeatureOnlyHere) {
            const onlyHereTitle = `Not in ${otherLabel}`
            pushUnique(rowClasses, 'is-diff-only-here')
            pushUnique(rowClasses, sideClass)
            pushUnique(titles, onlyHereTitle)
            badges.push(
                React.createElement(
                    'span',
                    {
                        key: 'only-here',
                        className: `compare-diff-badge only-here ${sideClass}`,
                        title: onlyHereTitle
                    },
                    'Only here'
                )
            )
        }

        if (hasNodeOwnChanges && nodeDiff) {
            pushUnique(rowClasses, 'is-diff-changed')
            badges.push(
                React.createElement(
                    'span',
                    {
                        key: 'changed',
                        className: 'compare-diff-badge changed'
                    },
                    'Changed'
                )
            )
            for (const kind of nodeDiff.changes) {
                const renamedTitle = kind === 'renamed' && nodeDiff.counterpartName
                    ? `Called ‘${nodeDiff.counterpartName}’ in ${otherLabel}`
                    : undefined
                if (renamedTitle) {
                    pushUnique(titles, renamedTitle)
                }
                badges.push(
                    React.createElement(
                        'span',
                        {
                            key: `chip-${kind}`,
                            className: `compare-diff-chip model-tree-diff-chip chip-${kind}`,
                            ...(renamedTitle ? { title: renamedTitle } : {})
                        },
                        COMPARE_CHANGE_LABELS[kind]
                    )
                )
            }
        } else if (!isNodeOnlyHere && !hasFeatureOnlyHere && hasFeatureChanged) {
            pushUnique(rowClasses, 'is-diff-changed')
            badges.push(
                React.createElement(
                    'span',
                    {
                        key: 'changed',
                        className: 'compare-diff-badge changed'
                    },
                    'Changed'
                )
            )
        }

        if (hasNodeChildDiffs && nodeDiff) {
            pushUnique(rowClasses, 'is-diff-ancestor')
            const countLabel = `${nodeDiff.childDiffCount} change${nodeDiff.childDiffCount === 1 ? '' : 's'}`
            badges.push(
                React.createElement(
                    'span',
                    {
                        key: 'child-diffs',
                        className: 'compare-diff-badge child-diffs',
                        title: `${countLabel} inside`
                    },
                    countLabel
                )
            )
        }

        if (hasHiddenChange) {
            const hiddenTitle = 'Changes inside – pick this option to see them'
            pushUnique(rowClasses, 'has-hidden-change')
            pushUnique(titles, hiddenTitle)
            badges.push(
                React.createElement('span', {
                    key: 'hidden-change',
                    className: 'compare-diff-dot has-hidden-change',
                    title: hiddenTitle,
                    'aria-hidden': 'true'
                })
            )
        }

        if (isRelocated) {
            pushUnique(rowClasses, 'is-relocated')
            const parentLabel = featureId ? relocatedParentLabels?.get(featureId) : undefined
            const relocatedTitle = parentLabel
                ? `In ${otherLabel} this is under ‘${parentLabel}’`
                : `Moved to a different group in ${otherLabel}`
            pushUnique(titles, relocatedTitle)
            badges.push(
                React.createElement(
                    'span',
                    {
                        key: 'relocated',
                        className: 'compare-relocated-icon',
                        title: relocatedTitle,
                        'aria-label': relocatedTitle
                    },
                    '↪'
                )
            )
        }

        const result: ModelGraphRowDecoration = {}
        if (rowClasses.length > 0) {
            result.rowClassName = rowClasses.join(' ')
        }
        if (badges.length > 0) {
            result.badges = React.createElement(React.Fragment, null, ...badges)
        }
        if (titles.length > 0) {
            result.title = titles.join(' · ')
        }
        return result
    }
}

export function mapTreePathToDerivedPath(
    treeIndexPath: string,
    treeIndex: NamePathIndex,
    derivedIndex: NamePathIndex
): string | undefined {
    const namePath = treeIndex.byIndexPath.get(treeIndexPath)
    if (namePath === undefined) {
        return undefined
    }
    return derivedIndex.byNamePath.get(namePath)
}

export function mapDerivedPathToTreePath(
    derivedIndexPath: string,
    derivedIndex: NamePathIndex,
    treeIndex: NamePathIndex
): string | undefined {
    const namePath = derivedIndex.byIndexPath.get(derivedIndexPath)
    if (namePath === undefined) {
        return undefined
    }
    return treeIndex.byNamePath.get(namePath)
}

export interface BuildCompareVisibleTreePathsInput {
    treeModel: Object3D | undefined
    diffResult: ModelTreeDiffResult | undefined
    side: CompareSide
    treeIndex: NamePathIndex
    derivedIndex: NamePathIndex
    nodeDiffByNamePath: ReadonlyMap<string, CompareTreeNodeDiff>
    featureDiffById: ReadonlyMap<string, CompareFeatureDiffEntry>
    hiddenChangeFeatureIds: ReadonlySet<string>
    relocatedFeatureIds?: ReadonlySet<string>
    isCollageMode?: boolean
}

export function buildCompareVisibleTreePaths(
    input: BuildCompareVisibleTreePathsInput
): Set<string> | undefined {
    const {
        treeModel,
        diffResult,
        side,
        treeIndex,
        derivedIndex,
        nodeDiffByNamePath,
        featureDiffById,
        hiddenChangeFeatureIds,
        relocatedFeatureIds,
        isCollageMode = false
    } = input

    if (!treeModel || !diffResult || isCollageMode) {
        return undefined
    }

    const ownOnlyStatus: TreeDiffStatus = side === 'a' ? 'only-a' : 'only-b'
    const visiblePaths = new Set<string>(['0'])

    const visit = (
        node: Object3D,
        path: string,
        isRoot: boolean,
        insideVisibleInactiveFeature: boolean
    ): boolean => {
        let ownVisible = false
        let nextInsideVisibleInactiveFeature = false

        if (!isRoot) {
            const tierInfo = resolveUvrTierInfo(node, false)
            if (tierInfo.tier === 'configuration') {
                return false
            }

            const namePath = treeIndex.byObject.get(node) ?? treeIndex.byIndexPath.get(path)
            const nodeDiff = namePath !== undefined ? nodeDiffByNamePath.get(namePath) : undefined
            const isNodeOnlyHere = Boolean(nodeDiff && nodeDiff.status === ownOnlyStatus)
            const hasNodeDiff = Boolean(
                nodeDiff
                && (isNodeOnlyHere
                    || (nodeDiff.status === 'modified' && (nodeDiff.hasOwnChanges || nodeDiff.childDiffCount > 0)))
            )

            const isInactiveInDerived = namePath === undefined || !derivedIndex.byNamePath.has(namePath)
            const featureId = tierInfo.tier === 'feature' && tierInfo.canonicalId
                ? (canonicalizeUvrId(tierInfo.canonicalId) || tierInfo.canonicalId)
                : ''
            const featureDiff = featureId ? featureDiffById.get(featureId) : undefined
            const hasFeatureDiff = Boolean(featureDiff)
            const hasHiddenChange = Boolean(
                isInactiveInDerived && featureId && hiddenChangeFeatureIds.has(featureId)
            )
            const isRelocated = Boolean(featureId && relocatedFeatureIds?.has(featureId))

            if (tierInfo.tier === 'feature') {
                ownVisible = hasNodeDiff || hasFeatureDiff || hasHiddenChange || isRelocated
                const canPropagateToParts = Boolean(
                    isInactiveInDerived
                    && (
                        hasNodeDiff
                        || hasHiddenChange
                        || isRelocated
                        || (featureDiff && (featureDiff.onlyHere || tierInfo.nature !== 'abstract'))
                    )
                )
                nextInsideVisibleInactiveFeature = canPropagateToParts
            } else {
                ownVisible = hasNodeDiff || (insideVisibleInactiveFeature && tierInfo.tier !== 'constraint')
                nextInsideVisibleInactiveFeature = insideVisibleInactiveFeature && tierInfo.tier !== 'constraint'
            }
        }

        let hasVisibleChild = false
        if (isGroupNode(node, isRoot) && !isLeafDatPartNode(node, isRoot)) {
            const childEntries = collectTreeChildEntries(node, path)
            for (const entry of childEntries) {
                if (visit(entry.object, entry.path, false, nextInsideVisibleInactiveFeature)) {
                    hasVisibleChild = true
                }
            }
        }

        if (isRoot || ownVisible || hasVisibleChild) {
            visiblePaths.add(path)
            return true
        }
        return false
    }

    visit(treeModel, '0', true, false)
    return visiblePaths
}
