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
    objectByIndexPath: Map<string, Object3D>
    indexPathByObject: WeakMap<Object3D, string>
    pathsByCanonicalUvrId: Map<string, string[]>
    pathsByStableId: Map<string, string[]>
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

function readTreeStableId(node: Object3D): string | undefined {
    const variantId = node.userData?.['variantId']
    if (typeof variantId === 'string' && variantId.trim().length > 0) {
        return `variant:${variantId.trim()}`
    }
    const id = node.userData?.['id']
    if (typeof id === 'string' && id.trim().length > 0) {
        return `id:${id.trim()}`
    }
    return undefined
}

function pushIndexListEntry(map: Map<string, string[]>, key: string, value: string): void {
    const list = map.get(key)
    if (list) {
        list.push(value)
    } else {
        map.set(key, [value])
    }
}

export function buildNamePathIndex(root: Object3D | undefined): NamePathIndex {
    const byObject = new WeakMap<Object3D, string>()
    const byNamePath = new Map<string, string>()
    const byIndexPath = new Map<string, string>()
    const objectByIndexPath = new Map<string, Object3D>()
    const indexPathByObject = new WeakMap<Object3D, string>()
    const pathsByCanonicalUvrId = new Map<string, string[]>()
    const pathsByStableId = new Map<string, string[]>()

    if (!root) {
        return {
            byObject,
            byNamePath,
            byIndexPath,
            objectByIndexPath,
            indexPathByObject,
            pathsByCanonicalUvrId,
            pathsByStableId
        }
    }

    const visit = (node: Object3D, indexPath: string, namePath: string, isRoot: boolean): void => {
        byObject.set(node, namePath)
        byNamePath.set(namePath, indexPath)
        byIndexPath.set(indexPath, namePath)
        objectByIndexPath.set(indexPath, node)
        indexPathByObject.set(node, indexPath)

        if (!isRoot) {
            const tierInfo = resolveUvrTierInfo(node, false)
            if (tierInfo.canonicalId) {
                const canonUvrId = canonicalizeUvrId(tierInfo.canonicalId) || tierInfo.canonicalId
                pushIndexListEntry(pathsByCanonicalUvrId, canonUvrId, indexPath)
            }
            const stableId = readTreeStableId(node)
            if (stableId) {
                pushIndexListEntry(pathsByStableId, stableId, indexPath)
            }
        }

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
    return {
        byObject,
        byNamePath,
        byIndexPath,
        objectByIndexPath,
        indexPathByObject,
        pathsByCanonicalUvrId,
        pathsByStableId
    }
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

export interface ResolveCompareTreeCounterpartInput {
    srcObject?: Object3D
    srcTreePath?: string
    srcTreeIndex: NamePathIndex
    dstTreeIndex: NamePathIndex
    srcNodeDiffByNamePath?: ReadonlyMap<string, CompareTreeNodeDiff>
    dstDerivedIndex?: NamePathIndex
    isCollageMode?: boolean
}

function resolveUvrCanonicalMatch(
    canonId: string,
    expectedTier: string | null,
    srcTreePath: string | undefined,
    srcTreeIndex: NamePathIndex,
    dstTreeIndex: NamePathIndex
): string | undefined {
    const dstRaw = dstTreeIndex.pathsByCanonicalUvrId.get(canonId)
    if (!dstRaw || dstRaw.length === 0) {
        return undefined
    }
    const dstFiltered = expectedTier
        ? dstRaw.filter(p => {
            const obj = dstTreeIndex.objectByIndexPath.get(p)
            return obj ? resolveUvrTierInfo(obj, p === '0').tier === expectedTier : false
        })
        : dstRaw
    const candidates = dstFiltered.length > 0 ? dstFiltered : dstRaw
    if (candidates.length === 1) {
        return candidates[0]
    }
    const srcRaw = srcTreeIndex.pathsByCanonicalUvrId.get(canonId) ?? []
    const srcFiltered = expectedTier
        ? srcRaw.filter(p => {
            const obj = srcTreeIndex.objectByIndexPath.get(p)
            return obj ? resolveUvrTierInfo(obj, p === '0').tier === expectedTier : false
        })
        : srcRaw
    const srcList = srcFiltered.length > 0 ? srcFiltered : srcRaw
    const occIdx = srcTreePath ? srcList.indexOf(srcTreePath) : -1
    if (occIdx >= 0 && occIdx < candidates.length) {
        return candidates[occIdx]
    }
    return candidates[0]
}

export function resolveCompareTreeCounterpartPath(
    input: ResolveCompareTreeCounterpartInput
): string | undefined {
    const {
        srcObject,
        srcTreePath,
        srcTreeIndex,
        dstTreeIndex,
        srcNodeDiffByNamePath,
        dstDerivedIndex,
        isCollageMode = false
    } = input

    const resolvedSrcObject = srcObject
        ?? (srcTreePath !== undefined ? srcTreeIndex.objectByIndexPath.get(srcTreePath) : undefined)
    const resolvedSrcTreePath = srcTreePath
        ?? (resolvedSrcObject ? srcTreeIndex.indexPathByObject.get(resolvedSrcObject) : undefined)
    const srcNamePath = (resolvedSrcObject ? srcTreeIndex.byObject.get(resolvedSrcObject) : undefined)
        ?? (resolvedSrcTreePath !== undefined ? srcTreeIndex.byIndexPath.get(resolvedSrcTreePath) : undefined)

    // 1. Root always maps to counterpart root
    if (resolvedSrcTreePath === '0' || srcNamePath === '') {
        return dstTreeIndex.byNamePath.get('')
    }

    // 2. Active diff counterpart (handles renamed and modified nodes); falls through on one-sided diffs
    if (!isCollageMode && srcNamePath !== undefined && srcNodeDiffByNamePath && dstDerivedIndex) {
        const nodeDiff = srcNodeDiffByNamePath.get(srcNamePath)
        if (nodeDiff?.counterpartIndexPath) {
            const mapped = mapDerivedPathToTreePath(
                nodeDiff.counterpartIndexPath,
                dstDerivedIndex,
                dstTreeIndex
            )
            if (mapped !== undefined) {
                return mapped
            }
        }
    }

    // 3. Direct namePath lookup (inactive UVR branches, unlinked/collage/pre-diff)
    if (srcNamePath !== undefined) {
        const direct = dstTreeIndex.byNamePath.get(srcNamePath)
        if (direct !== undefined) {
            return direct
        }
    }

    if (!resolvedSrcObject) {
        return undefined
    }

    // 4. UVR canonicalId lookup and ancestor walk for relocated features / subtrees
    const srcTier = resolveUvrTierInfo(resolvedSrcObject, false)
    const srcCanonId = srcTier.canonicalId
        ? (canonicalizeUvrId(srcTier.canonicalId) || srcTier.canonicalId)
        : ''

    if (srcCanonId && (srcTier.tier === 'feature' || srcTier.tier === 'constraint')) {
        const match = resolveUvrCanonicalMatch(
            srcCanonId,
            srcTier.tier,
            resolvedSrcTreePath,
            srcTreeIndex,
            dstTreeIndex
        )
        if (match !== undefined) {
            return match
        }
    } else {
        let nearestFeatureAncestor: {
            namePath: string
            treePath: string
            canonicalId: string
        } | null = null
        let nearestPartAncestor: {
            namePath: string
            treePath: string
            canonicalId: string
        } | null = null
        let cursor = resolvedSrcObject.parent
        while (cursor) {
            const ancNamePath = srcTreeIndex.byObject.get(cursor)
            if (ancNamePath === '') {
                break
            }
            if (ancNamePath !== undefined) {
                const ancTier = resolveUvrTierInfo(cursor, false)
                const ancCanon = ancTier.canonicalId
                    ? (canonicalizeUvrId(ancTier.canonicalId) || ancTier.canonicalId)
                    : ''
                const ancTreePath = srcTreeIndex.indexPathByObject.get(cursor)
                if (ancTreePath && ancCanon) {
                    if (!nearestPartAncestor && ancTier.tier === 'part') {
                        nearestPartAncestor = { namePath: ancNamePath, treePath: ancTreePath, canonicalId: ancCanon }
                    }
                    if (ancTier.tier === 'feature') {
                        nearestFeatureAncestor = { namePath: ancNamePath, treePath: ancTreePath, canonicalId: ancCanon }
                        break
                    }
                }
            }
            cursor = cursor.parent
        }

        if (nearestFeatureAncestor) {
            const dstFeaturePath = resolveUvrCanonicalMatch(
                nearestFeatureAncestor.canonicalId,
                'feature',
                nearestFeatureAncestor.treePath,
                srcTreeIndex,
                dstTreeIndex
            )
            if (dstFeaturePath !== undefined) {
                const dstFeatureNamePath = dstTreeIndex.byIndexPath.get(dstFeaturePath)
                const featurePrefix = `${nearestFeatureAncestor.namePath}/`
                if (dstFeatureNamePath !== undefined && srcNamePath && srcNamePath.startsWith(featurePrefix)) {
                    const relSuffix = srcNamePath.slice(featurePrefix.length)
                    const candidate = dstTreeIndex.byNamePath.get(`${dstFeatureNamePath}/${relSuffix}`)
                    if (candidate !== undefined) {
                        return candidate
                    }
                    if (nearestPartAncestor && nearestPartAncestor.namePath.startsWith(featurePrefix)) {
                        const dstPartPaths = (dstTreeIndex.pathsByCanonicalUvrId.get(nearestPartAncestor.canonicalId) ?? [])
                            .filter(p => {
                                const np = dstTreeIndex.byIndexPath.get(p)
                                return Boolean(np && np.startsWith(`${dstFeatureNamePath}/`))
                            })
                        const srcPartPaths = (srcTreeIndex.pathsByCanonicalUvrId.get(nearestPartAncestor.canonicalId) ?? [])
                            .filter(p => {
                                const np = srcTreeIndex.byIndexPath.get(p)
                                return Boolean(np && np.startsWith(featurePrefix))
                            })
                        if (srcPartPaths.length === 1 && dstPartPaths.length === 1) {
                            const dstPartNamePath = dstTreeIndex.byIndexPath.get(dstPartPaths[0])
                            const partPrefix = `${nearestPartAncestor.namePath}/`
                            if (dstPartNamePath && srcNamePath.startsWith(partPrefix)) {
                                const partRel = srcNamePath.slice(partPrefix.length)
                                const partCandidate = dstTreeIndex.byNamePath.get(`${dstPartNamePath}/${partRel}`)
                                if (partCandidate !== undefined) {
                                    return partCandidate
                                }
                            }
                        }
                    }
                    if (srcCanonId && srcTier.tier === 'part') {
                        const srcPartPaths = (srcTreeIndex.pathsByCanonicalUvrId.get(srcCanonId) ?? [])
                            .filter(p => {
                                const np = srcTreeIndex.byIndexPath.get(p)
                                return Boolean(np && np.startsWith(featurePrefix))
                            })
                        const dstPartPaths = (dstTreeIndex.pathsByCanonicalUvrId.get(srcCanonId) ?? [])
                            .filter(p => {
                                const np = dstTreeIndex.byIndexPath.get(p)
                                return Boolean(np && np.startsWith(`${dstFeatureNamePath}/`))
                            })
                        if (srcPartPaths.length === 1 && dstPartPaths.length === 1) {
                            return dstPartPaths[0]
                        }
                    }
                }
            }
        } else {
            if (srcCanonId && srcTier.tier === 'part') {
                const srcPaths = srcTreeIndex.pathsByCanonicalUvrId.get(srcCanonId)
                const dstPaths = dstTreeIndex.pathsByCanonicalUvrId.get(srcCanonId)
                if (srcPaths?.length === 1 && dstPaths?.length === 1) {
                    return dstPaths[0]
                }
            }
            if (nearestPartAncestor) {
                const srcPaths = srcTreeIndex.pathsByCanonicalUvrId.get(nearestPartAncestor.canonicalId)
                const dstPaths = dstTreeIndex.pathsByCanonicalUvrId.get(nearestPartAncestor.canonicalId)
                if (srcPaths?.length === 1 && dstPaths?.length === 1) {
                    const dstPartNamePath = dstTreeIndex.byIndexPath.get(dstPaths[0])
                    const partPrefix = `${nearestPartAncestor.namePath}/`
                    if (dstPartNamePath && srcNamePath && srcNamePath.startsWith(partPrefix)) {
                        const partRel = srcNamePath.slice(partPrefix.length)
                        const candidate = dstTreeIndex.byNamePath.get(`${dstPartNamePath}/${partRel}`)
                        if (candidate !== undefined) {
                            return candidate
                        }
                    }
                }
            }
        }
    }

    // 5. Unique persistent stableId fallback
    const stableId = readTreeStableId(resolvedSrcObject)
    if (stableId) {
        const srcPaths = srcTreeIndex.pathsByStableId.get(stableId)
        const dstPaths = dstTreeIndex.pathsByStableId.get(stableId)
        if (srcPaths?.length === 1 && dstPaths?.length === 1) {
            return dstPaths[0]
        }
    }

    // 6. No counterpart in destination tree
    return undefined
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
