import * as React from 'react'
import { Fragment, useMemo } from 'react'
import { NavLink } from 'react-router-dom'

import { VersionRead } from 'productboard-common'

import { humanizeUvrIdentifier } from '../../functions/plainLabels'
import { formatDateHourMinute } from '../../functions/time'
import { computeColor, computeTree } from '../../functions/tree'
import {
    DownloadIcon,
    EditIcon,
    MergeIcon,
    PartIcon,
    SettingsIcon,
    ShowIcon,
    VariantsIcon
} from '../icons/EditorIcons'

const SVG_HEIGHT = 33
const RATIO_TOTAL = 10
const RATIO_CURVE = 3

export type VersionTreeSelectionMode = 'single' | 'compare' | 'merge'

export interface VersionExtraActionContext {
    variantsActive?: boolean
    onToggleVariants?: (version: VersionRead) => void
}

export function hsl(hue: number, saturation = 50, level = 50): string {
    return `hsl(${hue}, ${saturation}%, ${level}%)`
}

export function formatVersionTag(version: Pick<VersionRead, 'major' | 'minor' | 'patch'>): string {
    return `v${version.major}.${version.minor}.${version.patch}`
}

export function isVersionMergeable(version: Pick<VersionRead, 'modelType' | 'deltaType'>): boolean {
    return version.modelType === 'ldraw-model' && version.deltaType === 'ldraw-delta'
}

export function isVersionLDrawEditable(version: Pick<VersionRead, 'modelType'>): boolean {
    return version.modelType === 'ldr' || version.modelType === 'mpd' || version.modelType === 'ldraw-model'
}

export function orderVersionsChronological(versions: VersionRead[]): VersionRead[] {
    return [...versions].sort((a, b) => a.created - b.created)
}

export function orderVersionsNewestFirst(versions: VersionRead[]): VersionRead[] {
    return orderVersionsChronological(versions).reverse()
}

export interface VersionUvrSummaryLike {
    isUvr: boolean
    variantNames: string[]
}

export interface ProductVersionPaneProps {
    productId: string
    versions: VersionRead[]
    hasUser: boolean
    canAuthor: boolean
    contextVersionId?: string
    selectionMode?: VersionTreeSelectionMode
    compareIds?: string[]
    mergeIds?: string[]
    uvrSummaries?: Record<string, VersionUvrSummaryLike>
    emptyStateIcon?: React.ReactNode
    renderAuthor: (version: VersionRead) => React.ReactNode
    renderPreview: (version: VersionRead) => React.ReactNode
    renderVariantPreview?: (version: VersionRead, variantName: string, index: number, total: number) => React.ReactNode
    onSelectVersion: (version: VersionRead) => void
    onCancelMode?: () => void
    onStartMerge?: () => void
}

export interface ProductVersionStageToolbarProps {
    productId: string
    activeVersion?: VersionRead
    activeHue?: number
    versionCount: number
    mergeableCount?: number
    variantsActive?: boolean
    compareActive?: boolean
    mergeActive?: boolean
    versionExtraActions?: (version: VersionRead, context?: VersionExtraActionContext) => React.ReactNode
    onFocus3D: (version: VersionRead) => void
    onToggleVariants?: (version: VersionRead) => void
    onToggleCompare: (version: VersionRead) => void
    onToggleMerge: (version: VersionRead) => void
    onOpenSettings: (version: VersionRead) => void
    onDownloadVersion: (version: VersionRead) => void
}

export const ProductVersionStageToolbar: React.FC<ProductVersionStageToolbarProps> = ({
    productId,
    activeVersion,
    versionCount,
    mergeableCount,
    variantsActive = false,
    compareActive = false,
    mergeActive = false,
    versionExtraActions,
    onFocus3D,
    onToggleVariants,
    onToggleCompare,
    onToggleMerge,
    onOpenSettings,
    onDownloadVersion
}) => {
    if (!activeVersion) {
        return null
    }

    const isLDrawEditable = isVersionLDrawEditable(activeVersion)
    const canMerge = mergeableCount !== undefined ? mergeableCount >= 2 : versionCount >= 2

    return (
        <header className='version-stage-toolbar' role='toolbar' aria-label='Model actions toolbar'>
            <div className='version-stage-actions' role='group' aria-label='Model version actions'>
                {isLDrawEditable ? (
                    <NavLink
                        className='version-action-btn primary'
                        title='Edit in 3D Brick Editor'
                        to={`/products/${productId}/versions/${activeVersion.versionId}/editor`}
                    >
                        <EditIcon/>
                        <span>Edit</span>
                    </NavLink>
                ) : (
                    <button
                        type='button'
                        className='version-action-btn primary'
                        title='View in 3D Viewer'
                        onClick={() => onFocus3D(activeVersion)}
                    >
                        <ShowIcon/>
                        <span>View 3D</span>
                    </button>
                )}
                {versionExtraActions
                    ? versionExtraActions(activeVersion, { variantsActive, onToggleVariants })
                    : (isLDrawEditable && onToggleVariants ? (
                        <button
                            type='button'
                            className={`version-action-btn ${variantsActive ? 'selected' : ''}`.trim()}
                            title='Mix & match variants in 3D'
                            aria-label='Mix & match variants in 3D'
                            aria-pressed={variantsActive}
                            onClick={() => onToggleVariants(activeVersion)}
                        >
                            <VariantsIcon/>
                            <span>Variants</span>
                        </button>
                    ) : null)}
                <button
                    type='button'
                    className={`version-action-btn ${compareActive ? 'selected-compare' : ''}`.trim()}
                    title={versionCount < 2 ? 'Add at least 2 models to compare in 3D' : 'Compare two models in 3D'}
                    aria-pressed={compareActive}
                    disabled={versionCount < 2}
                    onClick={() => onToggleCompare(activeVersion)}
                >
                    <ShowIcon/>
                    <span>Compare</span>
                </button>
                {isVersionMergeable(activeVersion) && (
                    <button
                        type='button'
                        className={`version-action-btn ${mergeActive ? 'selected' : ''}`.trim()}
                        title={canMerge ? 'Combine two models' : 'Create at least 2 brick models to combine'}
                        aria-pressed={mergeActive}
                        disabled={!canMerge}
                        onClick={() => onToggleMerge(activeVersion)}
                    >
                        <MergeIcon/>
                        <span>Merge</span>
                    </button>
                )}
                <button
                    type='button'
                    className='version-action-btn subtle'
                    title='Model settings'
                    aria-label='Model settings'
                    onClick={() => onOpenSettings(activeVersion)}
                >
                    <SettingsIcon/>
                    <span>Settings</span>
                </button>
                <a
                    className='version-action-btn subtle'
                    title='Download 3D file'
                    href={`#${activeVersion.versionId}.${activeVersion.modelType}`}
                    onClick={event => {
                        event.preventDefault()
                        onDownloadVersion(activeVersion)
                    }}
                >
                    <DownloadIcon/>
                    <span>Download</span>
                </a>
            </div>
        </header>
    )
}

export const ProductVersionPane: React.FC<ProductVersionPaneProps> = ({
    productId,
    versions,
    hasUser,
    canAuthor,
    contextVersionId,
    selectionMode = 'single',
    compareIds = [],
    mergeIds = [],
    uvrSummaries,
    emptyStateIcon,
    renderAuthor,
    renderPreview,
    renderVariantPreview,
    onSelectVersion,
    onCancelMode,
    onStartMerge
}) => {
    const chronologicalVersions = useMemo(
        () => orderVersionsChronological(versions),
        [versions]
    )
    const orderedVersions = useMemo(
        () => [...chronologicalVersions].reverse(),
        [chronologicalVersions]
    )
    const color = useMemo(
        () => computeColor(chronologicalVersions),
        [chronologicalVersions]
    )
    const tree = useMemo(
        () => computeTree(chronologicalVersions),
        [chronologicalVersions]
    )

    const compareVersionA = useMemo(
        () => (selectionMode === 'compare' && compareIds[0]
            ? orderedVersions.find(v => v.versionId === compareIds[0])
            : undefined),
        [selectionMode, compareIds, orderedVersions]
    )
    const compareVersionB = useMemo(
        () => (selectionMode === 'compare' && compareIds[1]
            ? orderedVersions.find(v => v.versionId === compareIds[1])
            : undefined),
        [selectionMode, compareIds, orderedVersions]
    )
    const mergeSelectedVersions = useMemo(() => {
        if (selectionMode !== 'merge') {
            return []
        }
        return mergeIds
            .map(id => orderedVersions.find(v => v.versionId === id))
            .filter((v): v is VersionRead => Boolean(v && isVersionMergeable(v)))
    }, [selectionMode, mergeIds, orderedVersions])

    const mergeVersion1 = mergeSelectedVersions[0]
    const mergeVersion2 = mergeSelectedVersions[1]
    const canStartMerge = Boolean(mergeVersion1 && mergeVersion2 && onStartMerge)

    return (
        <div className='version-list-pane'>
            <div className='header'>
                {hasUser ? (
                    canAuthor ? (
                        <>
                            <NavLink to={`/products/${productId}/versions/new/editor`} className='button green fill'>
                                <strong>New</strong> model
                            </NavLink>
                            <NavLink to={`/products/${productId}/versions/new/settings`} className='button green stroke'>
                                <strong>Upload</strong> model
                            </NavLink>
                        </>
                    ) : (
                        <a className='button green fill'>
                            <strong>New</strong> model <span className='badge'>requires role</span>
                        </a>
                    )
                ) : (
                    <NavLink to='/auth/email' className='button green fill'>
                        <strong>New</strong> model <span className='badge'>requires login</span>
                    </NavLink>
                )}
            </div>

            {selectionMode !== 'single' && orderedVersions.length > 0 && (
                <div className={`version-mode-banner mode-${selectionMode}`} role='status'>
                    <span className='version-mode-text'>
                        {selectionMode === 'compare' ? (
                            compareVersionA && compareVersionB
                                ? `Comparing A (${formatVersionTag(compareVersionA)}) ↔ B (${formatVersionTag(compareVersionB)}) — tap another model to switch B.`
                                : compareVersionA
                                    ? `Model A (${formatVersionTag(compareVersionA)}) selected — tap a second model to compare.`
                                    : 'Tap two models to compare in 3D.'
                        ) : (
                            mergeVersion1 && mergeVersion2
                                ? `Ready to combine ${formatVersionTag(mergeVersion1)} + ${formatVersionTag(mergeVersion2)}.`
                                : mergeVersion1
                                    ? `1 / 2 selected (${formatVersionTag(mergeVersion1)}) — tap a second brick model.`
                                    : 'Pick 2 brick models to combine (0 / 2).'
                        )}
                    </span>
                    <div className='version-mode-actions'>
                        {selectionMode === 'merge' && canStartMerge && mergeVersion1 && mergeVersion2 && (
                            <button
                                type='button'
                                className='button fill green version-mode-start-btn'
                                onClick={onStartMerge}
                            >
                                Start Merge ({formatVersionTag(mergeVersion1)} + {formatVersionTag(mergeVersion2)}) →
                            </button>
                        )}
                        {onCancelMode && (
                            <button
                                type='button'
                                className='version-mini-btn version-mode-cancel-btn'
                                onClick={onCancelMode}
                            >
                                {selectionMode === 'compare' && compareVersionA && compareVersionB ? 'Done' : 'Cancel'}
                            </button>
                        )}
                    </div>
                </div>
            )}

            {orderedVersions.length === 0 ? (
                <div className='main center'>
                    <div>
                        {emptyStateIcon || <PartIcon className='version-empty-icon'/>}
                        <p>No models yet. Start a new 3D brick model above!</p>
                    </div>
                </div>
            ) : (
                <div className='main'>
                    <div className='widget version_tree'>
                        {orderedVersions.map((curVers, curVersIdx) => {
                            const versionHue = color[curVers.versionId] ?? 240
                            const compareSlot = selectionMode === 'compare' ? compareIds.indexOf(curVers.versionId) : -1
                            const mergeSlot = selectionMode === 'merge' ? mergeIds.indexOf(curVers.versionId) : -1
                            const isMergeDisabled = selectionMode === 'merge' && !isVersionMergeable(curVers)
                            const isSelected = selectionMode === 'single'
                                ? contextVersionId === curVers.versionId
                                : (compareSlot >= 0 || mergeSlot >= 0)
                            const cardClasses = [
                                'version',
                                isSelected ? 'selected' : '',
                                compareSlot === 0 ? 'compare-a' : '',
                                compareSlot === 1 ? 'compare-b' : '',
                                mergeSlot >= 0 ? 'merge-picked' : '',
                                isMergeDisabled ? 'merge-disabled' : ''
                            ].filter(Boolean).join(' ')
                            const slotLabel = compareSlot === 0
                                ? ' (Compare A)'
                                : compareSlot === 1
                                    ? ' (Compare B)'
                                    : mergeSlot === 0
                                        ? ' (Merge 1)'
                                        : mergeSlot === 1
                                            ? ' (Merge 2)'
                                            : isMergeDisabled
                                                ? ' (Not mergeable)'
                                                : ''

                            const summary = uvrSummaries?.[curVers.versionId]
                            const variantNames = summary?.isUvr
                                ? summary.variantNames.map(name => name.trim()).filter(Boolean)
                                : []
                            const showVariantCollage = variantNames.length >= 2

                            return (
                                <Fragment key={curVers.versionId}>
                                    {curVersIdx > 0 && tree[curVersIdx - 1] && tree[curVersIdx] && (
                                        <div className='between'>
                                            <svg width={`${1.5 + Math.max(1 + tree[curVersIdx - 1].afterRest.length, tree[curVersIdx].before.length) * 1.5}em`} height={SVG_HEIGHT}>
                                                <defs>
                                                    {tree[curVersIdx - 1].afterFirst.map((prevVersId, prevVersIdx) => {
                                                        const versionId = tree[curVersIdx - 1].versionId
                                                        const id = `gradient-${curVersIdx}-${prevVersIdx}`
                                                        const colorA = hsl(color[versionId])
                                                        const colorB = hsl(color[prevVersId])
                                                        return tree[curVersIdx].before.includes(prevVersId) && colorA !== colorB && (
                                                            <linearGradient key={prevVersId} id={id} x1='0' y1='0' x2='0' y2='100%'>
                                                                <stop offset='0' stopColor={colorA}/>
                                                                <stop offset='1' stopColor={colorB}/>
                                                            </linearGradient>
                                                        )
                                                    })}
                                                    {tree[curVersIdx - 1].afterRest.map((prevVersId, prevVersIdx) => {
                                                        const id = `gradient-${curVersIdx}-${tree[curVersIdx - 1].afterFirst.length + prevVersIdx}`
                                                        const colorA = hsl(color[prevVersId])
                                                        const colorB = hsl(color[prevVersId])
                                                        return tree[curVersIdx].before.includes(prevVersId) && colorA !== colorB && (
                                                            <linearGradient key={prevVersId} id={id} x1='0' y1='0' x2='0' y2='100%'>
                                                                <stop offset='0' stopColor={colorA}/>
                                                                <stop offset='1' stopColor={colorB}/>
                                                            </linearGradient>
                                                        )
                                                    })}
                                                </defs>
                                                {tree[curVersIdx - 1].afterFirst.map((prevVersId, prevVersIdx) => {
                                                    const x1 = 24
                                                    const x3 = 24 + tree[curVersIdx].before.indexOf(prevVersId) * 24
                                                    const x2 = (x1 + x3) / 2
                                                    const y1 = 0
                                                    const y2 = SVG_HEIGHT / RATIO_TOTAL * RATIO_CURVE
                                                    const y3 = SVG_HEIGHT / 2
                                                    const y4 = SVG_HEIGHT / RATIO_TOTAL * (RATIO_TOTAL - RATIO_CURVE)
                                                    const y5 = SVG_HEIGHT
                                                    const d = `M ${x1} ${y1} Q ${x1} ${y2} , ${x2} ${y3} Q ${x3} ${y4} , ${x3} ${y5}`
                                                    const stroke = color[prevVersId] === color[tree[curVersIdx - 1].versionId] ? hsl(color[prevVersId]) : `url(#gradient-${curVersIdx}-${prevVersIdx})`

                                                    return tree[curVersIdx].before.includes(prevVersId) && (
                                                        x1 === x2 ? (
                                                            <g key={prevVersId}>
                                                                <line x1={x1} y1='0' x2={x3 + 0.0001} y2={y5} className='background'/>
                                                                <line x1={x1} y1='0' x2={x3 + 0.0001} y2={y5} className='foreground' stroke={stroke}/>
                                                            </g>
                                                        ) : (
                                                            <g key={prevVersId}>
                                                                <path d={d} className='background'/>
                                                                <path d={d} className='foreground' stroke={stroke}/>
                                                            </g>
                                                        )
                                                    )
                                                })}
                                                {tree[curVersIdx - 1].afterRest.map((prevVersId, prevVersIdx) => {
                                                    const x1 = 48 + prevVersIdx * 24
                                                    const x3 = 24.0001 + tree[curVersIdx].before.indexOf(prevVersId) * 24
                                                    const x2 = (x1 + x3) / 2
                                                    const y1 = 0
                                                    const y2 = SVG_HEIGHT / RATIO_TOTAL * RATIO_CURVE
                                                    const y3 = SVG_HEIGHT / 2
                                                    const y4 = SVG_HEIGHT / RATIO_TOTAL * (RATIO_TOTAL - RATIO_CURVE)
                                                    const y5 = SVG_HEIGHT
                                                    const d = `M ${x1} ${y1} Q ${x1} ${y2} , ${x2} ${y3} Q ${x3} ${y4} , ${x3} ${y5}`
                                                    const stroke = hsl(color[prevVersId])

                                                    return tree[curVersIdx].before.includes(prevVersId) && (
                                                        x1 === x2 ? (
                                                            <g key={prevVersId}>
                                                                <line x1={x1} y1='0' x2={x3 + 0.0001} y2={y5} className='background'/>
                                                                <line x1={x1} y1='0' x2={x3 + 0.0001} y2={y5} className='foreground' stroke={stroke}/>
                                                            </g>
                                                        ) : (
                                                            <g key={prevVersId}>
                                                                <path d={d} className='background'/>
                                                                <path d={d} className='foreground' stroke={stroke}/>
                                                            </g>
                                                        )
                                                    )
                                                })}
                                            </svg>
                                        </div>
                                    )}
                                    <div
                                        data-version-id={curVers.versionId}
                                        role='button'
                                        tabIndex={0}
                                        aria-pressed={isSelected}
                                        aria-disabled={isMergeDisabled || undefined}
                                        aria-label={`Select model ${formatVersionTag(curVers)}${slotLabel}`}
                                        className={cardClasses}
                                        onClick={() => {
                                            if (!isMergeDisabled) {
                                                onSelectVersion(curVers)
                                            }
                                        }}
                                        onKeyDown={event => {
                                            if (!isMergeDisabled && (event.key === 'Enter' || event.key === ' ')) {
                                                event.preventDefault()
                                                onSelectVersion(curVers)
                                            }
                                        }}
                                    >
                                        <div
                                            className='tree'
                                            style={{ width: `${1.5 + (tree[curVersIdx]?.before.length || 1) * 1.5}em` }}
                                        >
                                            <div>
                                                {tree[curVersIdx] ? (
                                                    <svg width={`${1.5 + Math.max(tree[curVersIdx].before.length) * 1.5}em`} height='100000px'>
                                                        {[...Array(tree[curVersIdx].before.length).keys()].map(number => {
                                                            const hasNoSuccessors = (number === 0 && (curVersIdx === 0 || !(tree[curVersIdx - 1].afterFirst.includes(curVers.versionId) || tree[curVersIdx - 1].afterRest.includes(curVers.versionId))))
                                                            const hasNoPredecessors = (number === 0 && tree[curVersIdx].afterFirst.length === 0)
                                                            const x = `${1.5 + number * 1.5}em`
                                                            const y1 = (hasNoSuccessors ? '0.75em' : '0')
                                                            const y2 = (hasNoPredecessors ? '0.75em' : '100%')
                                                            const stroke = hsl(color[tree[curVersIdx].before[number]])
                                                            return <line key={number} x1={x} y1={y1} x2={x} y2={y2} className='vertical' stroke={stroke}/>
                                                        })}
                                                        <line x1='1.5em' y1='0.75em' x2='100%' y2='0.75em' className='horizontal background' stroke={hsl(versionHue)}/>
                                                        <line x1='1.5em' y1='0.75em' x2='100%' y2='0.75em' className='horizontal foreground' stroke={hsl(versionHue)}/>
                                                        <circle cx='1.5em' cy='0.75em' r='0.5em' className='background'/>
                                                        <circle cx='1.5em' cy='0.75em' r='0.5em' className='foreground' fill={hsl(versionHue)}/>
                                                    </svg>
                                                ) : (
                                                    <svg width='2.5em' height='100%'>
                                                        <circle cx='1.25em' cy='0.75em' r='0.5em' className='foreground' fill={hsl(versionHue)}/>
                                                    </svg>
                                                )}
                                            </div>
                                        </div>
                                        <div className='text'>
                                            <div className='version-card-header'>
                                                <span className='version-number'>
                                                    <span className='badge version-badge' style={{ backgroundColor: hsl(versionHue) }}>
                                                        {formatVersionTag(curVers)}
                                                    </span>
                                                    {compareSlot === 0 && (
                                                        <span className='badge version-pick-badge pick-a'>A</span>
                                                    )}
                                                    {compareSlot === 1 && (
                                                        <span className='badge version-pick-badge pick-b'>B</span>
                                                    )}
                                                    {mergeSlot === 0 && (
                                                        <span className='badge version-pick-badge pick-1'>1</span>
                                                    )}
                                                    {mergeSlot === 1 && (
                                                        <span className='badge version-pick-badge pick-2'>2</span>
                                                    )}
                                                    {isMergeDisabled && (
                                                        <span className='version-merge-unavailable'>Not mergeable</span>
                                                    )}
                                                </span>
                                                <span className='version-timestamp'>
                                                    {formatDateHourMinute(new Date(curVers.created))}
                                                </span>
                                                <span className='version-maker'>
                                                    {renderAuthor(curVers)}
                                                </span>
                                            </div>
                                            <div className='version-card-body'>
                                                <span className='description'>
                                                    {curVers.description || 'Model snapshot'}
                                                </span>
                                            </div>
                                        </div>
                                        <div className={`model ${showVariantCollage ? 'has-variant-collage' : ''}`.trim()}>
                                            {showVariantCollage ? (
                                                <div
                                                    className={`version-variant-collage ${
                                                        variantNames.length === 2
                                                            ? 'collage-2'
                                                            : variantNames.length === 3
                                                                ? 'collage-3'
                                                                : variantNames.length === 4
                                                                    ? 'collage-4'
                                                                    : 'collage-many'
                                                    }`}
                                                    data-variant-count={variantNames.length}
                                                    aria-label={`${variantNames.length} model variants`}
                                                >
                                                    {variantNames.map((variantName, variantIdx) => {
                                                        const label = humanizeUvrIdentifier(variantName) || variantName
                                                        return (
                                                            <span
                                                                key={`${curVers.versionId}:${variantName}:${variantIdx}`}
                                                                className='version-variant-collage-tile'
                                                                data-variant-name={variantName}
                                                                title={label}
                                                            >
                                                                {renderVariantPreview
                                                                    ? renderVariantPreview(curVers, variantName, variantIdx, variantNames.length)
                                                                    : <span className='version-variant-collage-label'>{label}</span>}
                                                            </span>
                                                        )
                                                    })}
                                                </div>
                                            ) : renderPreview(curVers)}
                                        </div>
                                    </div>
                                </Fragment>
                            )
                        })}
                    </div>
                </div>
            )}
        </div>
    )
}
