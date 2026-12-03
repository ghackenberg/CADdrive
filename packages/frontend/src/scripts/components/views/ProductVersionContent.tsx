import * as React from 'react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'

import { VersionRead } from 'productboard-common'
import { CustomLDrawDocument, CustomLDrawModelPart, validateVersionsForMerge } from 'productboard-ldraw'

import { getPlainPartLabel } from '../../functions/plainLabels'
import { formatDateHourMinute } from '../../functions/time'
import { computeColor, computeTree } from '../../functions/tree'
import {
    BackIcon,
    ChevronRightIcon,
    DownloadIcon,
    EditIcon,
    MergeIcon,
    PartIcon,
    SettingsIcon,
    ShowIcon
} from '../icons/EditorIcons'
import { LegalFooter } from '../snippets/LegalFooter'

const SVG_HEIGHT = 33
const RATIO_TOTAL = 10
const RATIO_CURVE = 3

export interface BomDeltaSummary {
    loading: boolean
    isLDraw: boolean
    addedCount: number
    removedCount: number
    changedCount: number
    items: string[]
    moreCount?: number
    error?: string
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

export function collectBrickParts(doc: CustomLDrawDocument): CustomLDrawModelPart[] {
    const out: CustomLDrawModelPart[] = []
    const isBrickLine = (part: CustomLDrawModelPart) => {
        const lower = (part.name || '').trim().toLowerCase()
        return lower.length > 0
            && !lower.startsWith('ct_')
            && !lower.startsWith('ft_')
            && !lower.startsWith('pt_')
            && !part.submodel
    }
    for (const part of doc.parts || []) {
        if (isBrickLine(part)) {
            out.push(part)
        }
    }
    for (const sub of doc.submodels || []) {
        const subName = (sub.name || '').trim().toLowerCase()
        if (subName.startsWith('ct_') || subName.startsWith('ft_cst_')) {
            continue
        }
        for (const part of sub.parts || []) {
            if (isBrickLine(part)) {
                out.push(part)
            }
        }
    }
    return out
}

export function computeBomDelta(docA: CustomLDrawDocument, docB: CustomLDrawDocument): Omit<BomDeltaSummary, 'loading' | 'isLDraw'> {
    const partsA = collectBrickParts(docA)
    const partsB = collectBrickParts(docB)

    const countByLabel = (parts: CustomLDrawModelPart[]) => {
        const map = new Map<string, number>()
        for (const part of parts) {
            const label = getPlainPartLabel(part.name)
            map.set(label, (map.get(label) || 0) + 1)
        }
        return map
    }

    const mapA = countByLabel(partsA)
    const mapB = countByLabel(partsB)
    const labels = Array.from(new Set([...mapA.keys(), ...mapB.keys()]))

    let addedCount = 0
    let removedCount = 0
    const deltaEntries: Array<{ text: string; magnitude: number }> = []

    for (const label of labels) {
        const a = mapA.get(label) || 0
        const b = mapB.get(label) || 0
        if (b > a) {
            const diff = b - a
            addedCount += diff
            deltaEntries.push({ text: `+${diff} ${label}`, magnitude: diff })
        } else if (a > b) {
            const diff = a - b
            removedCount += diff
            deltaEntries.push({ text: `-${diff} ${label}`, magnitude: diff })
        }
    }

    deltaEntries.sort((x, y) => y.magnitude - x.magnitude)

    const colorMapA = new Map<string, string>()
    for (const part of partsA) {
        if (part.id) {
            colorMapA.set(part.id, part.color)
        }
    }
    let changedCount = 0
    for (const part of partsB) {
        if (part.id && colorMapA.has(part.id) && colorMapA.get(part.id) !== part.color) {
            changedCount++
        }
    }

    const items = deltaEntries.slice(0, 6).map(entry => entry.text)
    const moreCount = Math.max(0, deltaEntries.length - 6)

    return {
        addedCount,
        removedCount,
        changedCount,
        items,
        ...(moreCount > 0 ? { moreCount } : {})
    }
}

export interface ProductVersionPaneProps {
    productId: string
    versions: VersionRead[]
    hasUser: boolean
    canAuthor: boolean
    contextVersionId?: string
    detailVersionId: string | null
    compareIds: string[]
    compareActive: boolean
    splitRatio: number
    bomDelta: BomDeltaSummary | null
    mergeIds: string[]
    initialCompareOpen?: boolean
    initialCombineOpen?: boolean
    emptyStateIcon?: React.ReactNode
    versionExtraActions?: (version: VersionRead) => React.ReactNode
    renderAuthor: (version: VersionRead) => React.ReactNode
    renderPreview: (version: VersionRead) => React.ReactNode
    onSelectVersion: (version: VersionRead) => void
    onBackToHistory: () => void
    onFocus3D: (version: VersionRead) => void
    onDownloadVersion: (version: VersionRead) => void
    onSetCompareIds: (ids: string[]) => void
    onSetCompareActive: (active: boolean) => void
    onSwapCompare: () => void
    onSplitRatioChange: (ratio: number) => void
    onSetMergeIds: (ids: string[]) => void
}

export const ProductVersionPane: React.FC<ProductVersionPaneProps> = ({
    productId,
    versions,
    hasUser,
    canAuthor,
    contextVersionId,
    detailVersionId,
    compareIds,
    compareActive,
    splitRatio,
    bomDelta,
    mergeIds,
    initialCompareOpen = false,
    initialCombineOpen = false,
    emptyStateIcon,
    versionExtraActions,
    renderAuthor,
    renderPreview,
    onSelectVersion,
    onBackToHistory,
    onFocus3D,
    onDownloadVersion,
    onSetCompareIds,
    onSetCompareActive,
    onSwapCompare,
    onSplitRatioChange,
    onSetMergeIds
}) => {
    const [comparePanelOpen, setComparePanelOpen] = useState(initialCompareOpen)
    const [combinePanelOpen, setCombinePanelOpen] = useState(initialCombineOpen)
    const comparePanelRef = useRef<HTMLElement | null>(null)
    const combinePanelRef = useRef<HTMLElement | null>(null)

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

    const detailVersion = useMemo(
        () => (detailVersionId ? orderedVersions.find(v => v.versionId === detailVersionId) || null : null),
        [detailVersionId, orderedVersions]
    )

    useEffect(() => {
        if (!detailVersion) {
            setComparePanelOpen(false)
            setCombinePanelOpen(false)
        }
    }, [detailVersion])

    const compareVersionA = useMemo(
        () => orderedVersions.find(v => v.versionId === compareIds[0]),
        [orderedVersions, compareIds]
    )
    const compareVersionB = useMemo(
        () => orderedVersions.find(v => v.versionId === compareIds[1]),
        [orderedVersions, compareIds]
    )

    const otherCompareCandidates = useMemo(() => {
        if (!compareVersionA) {
            return detailVersion
                ? orderedVersions.filter(v => v.versionId !== detailVersion.versionId)
                : orderedVersions
        }
        return orderedVersions.filter(v => v.versionId !== compareVersionA.versionId)
    }, [orderedVersions, compareVersionA, detailVersion])

    const otherMergeableVersions = useMemo(() => {
        if (!detailVersion || !isVersionMergeable(detailVersion)) {
            return []
        }
        return orderedVersions.filter(v => v.versionId !== detailVersion.versionId && isVersionMergeable(v))
    }, [orderedVersions, detailVersion])

    const activeMergeVersions = useMemo(() => {
        if (!detailVersion || !isVersionMergeable(detailVersion)) {
            return []
        }
        const selectedSet = new Set(mergeIds)
        selectedSet.add(detailVersion.versionId)
        return orderedVersions.filter(v => selectedSet.has(v.versionId) && isVersionMergeable(v))
    }, [detailVersion, mergeIds, orderedVersions])

    const mergeValidation = useMemo(
        () => validateVersionsForMerge(activeMergeVersions),
        [activeMergeVersions]
    )

    function handleToggleDetailCompare(version: VersionRead) {
        if (orderedVersions.length < 2) {
            return
        }
        if (comparePanelOpen) {
            setComparePanelOpen(false)
            return
        }
        setCombinePanelOpen(false)
        setComparePanelOpen(true)
        const existingOther = compareIds.find(id => id !== version.versionId)
        const fallbackOther = orderedVersions.find(v => v.versionId !== version.versionId)?.versionId
        const partnerId = existingOther || fallbackOther
        if (partnerId) {
            onSetCompareIds([version.versionId, partnerId])
            onSetCompareActive(true)
        }
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(() => {
                comparePanelRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
            })
        }
    }

    function handleCompareTargetChange(newTargetId: string) {
        const baseA = compareVersionA || detailVersion
        if (!baseA || !newTargetId || newTargetId === baseA.versionId) {
            return
        }
        onSetCompareIds([baseA.versionId, newTargetId])
        onSetCompareActive(true)
    }

    function handleToggleDetailCombine(version: VersionRead) {
        if (!isVersionMergeable(version)) {
            return
        }
        if (combinePanelOpen) {
            setCombinePanelOpen(false)
            return
        }
        setComparePanelOpen(false)
        onSetCompareActive(false)
        setCombinePanelOpen(true)
        const partnerIds = mergeIds.filter(id => id !== version.versionId)
        if (partnerIds.length > 0) {
            onSetMergeIds([version.versionId, ...partnerIds])
        } else if (otherMergeableVersions.length > 0) {
            onSetMergeIds([version.versionId, otherMergeableVersions[0].versionId])
        } else {
            onSetMergeIds([version.versionId])
        }
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(() => {
                combinePanelRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
            })
        }
    }

    function handleToggleMergePartner(detailVer: VersionRead, partnerId: string) {
        const currentPartners = mergeIds.filter(id => id !== detailVer.versionId)
        const nextPartners = currentPartners.includes(partnerId)
            ? currentPartners.filter(id => id !== partnerId)
            : [...currentPartners, partnerId]
        onSetMergeIds([detailVer.versionId, ...nextPartners])
    }

    function renderCompareSplitAndDelta() {
        if (!compareActive || !compareVersionA || !compareVersionB) {
            return null
        }
        const pctA = Math.round(splitRatio * 100)
        return (
            <div className='version-split-controls'>
                <label className='version-split-label'>
                    <span>3D Split ({pctA}% A / {100 - pctA}% B)</span>
                    <input
                        type='range'
                        min={5}
                        max={95}
                        value={pctA}
                        onChange={event => onSplitRatioChange(Number(event.currentTarget.value) / 100)}
                    />
                </label>
                {bomDelta && (
                    <div className='version-bom-delta'>
                        {bomDelta.loading ? (
                            <span>Comparing brick lists…</span>
                        ) : bomDelta.error ? (
                            <span>Brick delta unavailable: {bomDelta.error}</span>
                        ) : !bomDelta.isLDraw ? (
                            <span>3D geometry split active (non-brick model format).</span>
                        ) : (
                            <>
                                <span className='version-delta-summary'>
                                    <strong>Parts Delta (A → B):</strong>{' '}
                                    +{bomDelta.addedCount} added, -{bomDelta.removedCount} removed
                                    {bomDelta.changedCount > 0 ? `, ~${bomDelta.changedCount} color changed` : ''}
                                </span>
                                {(bomDelta.items.length > 0 || (bomDelta.moreCount && bomDelta.moreCount > 0)) && (
                                    <span className='version-delta-chips'>
                                        {bomDelta.items.map(item => (
                                            <span
                                                key={item}
                                                className={`badge ${item.startsWith('+') ? 'added' : item.startsWith('-') ? 'removed' : ''}`.trim()}
                                            >
                                                {item}
                                            </span>
                                        ))}
                                        {bomDelta.moreCount && bomDelta.moreCount > 0 ? (
                                            <span className='badge more'>+{bomDelta.moreCount} more</span>
                                        ) : null}
                                    </span>
                                )}
                            </>
                        )}
                    </div>
                )}
            </div>
        )
    }

    if (detailVersion) {
        const versionHue = color[detailVersion.versionId] ?? 240
        const isLDrawEditable = isVersionLDrawEditable(detailVersion)
        const isCompareVisibleInDetail = comparePanelOpen || (compareActive && compareIds.length === 2)
        const activeCompareA = compareVersionA || detailVersion

        return (
            <div className='version-list-pane'>
                <div className='header version-detail-header'>
                    <button
                        type='button'
                        className='version-back-btn'
                        onClick={onBackToHistory}
                    >
                        <BackIcon/>
                        <span>Back to version history</span>
                    </button>
                </div>

                <div className='main version-detail-main'>
                    <section className='version-detail-card' aria-label={`Details for ${formatVersionTag(detailVersion)}`}>
                        <div className='version-detail-preview'>
                            {renderPreview(detailVersion)}
                        </div>
                        <div className='version-detail-meta'>
                            <div className='version-detail-title-row'>
                                <span className='version-color-dot' style={{ backgroundColor: hsl(versionHue) }}/>
                                <h2 className='version-detail-title'>{formatVersionTag(detailVersion)}</h2>
                            </div>
                            <div className='version-detail-submeta'>
                                <span className='version-timestamp'>{formatDateHourMinute(new Date(detailVersion.created))}</span>
                                <span className='version-maker'>{renderAuthor(detailVersion)}</span>
                            </div>
                            <p className='version-detail-description'>
                                {detailVersion.description || 'Build snapshot'}
                            </p>
                        </div>
                    </section>

                    <div className='version-detail-actions' role='group' aria-label='Version actions'>
                        {isLDrawEditable ? (
                            <NavLink
                                className='version-action-btn primary'
                                title='Open in 3D Brick Editor'
                                to={`/products/${productId}/versions/${detailVersion.versionId}/editor`}
                            >
                                <EditIcon/>
                                <span>Open</span>
                            </NavLink>
                        ) : (
                            <button
                                type='button'
                                className='version-action-btn primary'
                                title='Open in 3D Viewer'
                                onClick={() => onFocus3D(detailVersion)}
                            >
                                <ShowIcon/>
                                <span>Open</span>
                            </button>
                        )}
                        {versionExtraActions && versionExtraActions(detailVersion)}
                        <button
                            type='button'
                            className={`version-action-btn ${isCompareVisibleInDetail ? 'selected-compare' : ''}`.trim()}
                            title={orderedVersions.length < 2 ? 'Add at least 2 versions to compare in 3D' : 'Compare two versions in 3D'}
                            disabled={orderedVersions.length < 2}
                            onClick={() => handleToggleDetailCompare(detailVersion)}
                        >
                            <ShowIcon/>
                            <span>Compare</span>
                        </button>
                        {isVersionMergeable(detailVersion) && (
                            <button
                                type='button'
                                className={`version-action-btn ${combinePanelOpen ? 'selected' : ''}`.trim()}
                                title='Combine with another build version'
                                onClick={() => handleToggleDetailCombine(detailVersion)}
                            >
                                <MergeIcon/>
                                <span>Combine</span>
                            </button>
                        )}
                        <NavLink
                            className='version-action-btn subtle'
                            title='Version settings'
                            to={`/products/${productId}/versions/${detailVersion.versionId}/settings`}
                        >
                            <SettingsIcon/>
                            <span>Settings</span>
                        </NavLink>
                        <a
                            className='version-action-btn subtle'
                            title='Download 3D file'
                            href={`#${detailVersion.versionId}.${detailVersion.modelType}`}
                            onClick={event => {
                                event.preventDefault()
                                onDownloadVersion(detailVersion)
                            }}
                        >
                            <DownloadIcon/>
                            <span>Download</span>
                        </a>
                    </div>

                    {isCompareVisibleInDetail && orderedVersions.length >= 2 && (
                        <section ref={comparePanelRef} className='version-detail-panel compare' aria-label='Compare versions in 3D'>
                            <div className='version-detail-panel-header'>
                                <h3>Compare in 3D</h3>
                                <button
                                    type='button'
                                    className='version-mini-btn'
                                    onClick={() => {
                                        setComparePanelOpen(false)
                                        onSetCompareActive(false)
                                        onSetCompareIds([])
                                    }}
                                >
                                    Clear
                                </button>
                            </div>
                            <div className='version-selection-row'>
                                <span className='badge blue'>A: {formatVersionTag(activeCompareA)}</span>
                                <span className='version-arrow'>⇄</span>
                                <label className='version-compare-select-wrap'>
                                    <span className='version-sr-label'>B:</span>
                                    <select
                                        className='version-compare-select'
                                        aria-label='Compare with version'
                                        value={compareVersionB ? compareVersionB.versionId : ''}
                                        onChange={event => handleCompareTargetChange(event.currentTarget.value)}
                                    >
                                        {otherCompareCandidates.map(candidate => (
                                            <option key={candidate.versionId} value={candidate.versionId}>
                                                {`${formatVersionTag(candidate)} · ${formatDateHourMinute(new Date(candidate.created))}${candidate.description ? ` — ${candidate.description}` : ''}`}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                {compareVersionA && compareVersionB && (
                                    <>
                                        <button type='button' className='version-mini-btn' onClick={onSwapCompare}>
                                            Swap A ⇄ B
                                        </button>
                                        <button
                                            type='button'
                                            className={`version-mini-btn ${compareActive ? 'active' : ''}`.trim()}
                                            onClick={() => onSetCompareActive(!compareActive)}
                                        >
                                            {compareActive ? 'Hide 3D Split' : 'Show 3D Split'}
                                        </button>
                                    </>
                                )}
                            </div>
                            {renderCompareSplitAndDelta()}
                        </section>
                    )}

                    {combinePanelOpen && isVersionMergeable(detailVersion) && (
                        <section ref={combinePanelRef} className='version-detail-panel combine' aria-label='Combine versions'>
                            <div className='version-detail-panel-header'>
                                <h3>Combine Versions</h3>
                                <button
                                    type='button'
                                    className='version-mini-btn'
                                    onClick={() => {
                                        setCombinePanelOpen(false)
                                        onSetMergeIds([])
                                    }}
                                >
                                    Close
                                </button>
                            </div>
                            {otherMergeableVersions.length === 0 ? (
                                <p className='version-guidance-note'>
                                    Create at least one more brick build version to combine designs.
                                </p>
                            ) : (
                                <>
                                    <p className='version-guidance-note'>
                                        Combining <strong>{formatVersionTag(detailVersion)}</strong> with selected version(s):
                                    </p>
                                    <div className='version-combine-list'>
                                        {otherMergeableVersions.map(candidate => {
                                            const checked = mergeIds.includes(candidate.versionId)
                                            return (
                                                <label key={candidate.versionId} className={`version-combine-option ${checked ? 'checked' : ''}`.trim()}>
                                                    <input
                                                        type='checkbox'
                                                        checked={checked}
                                                        onChange={() => handleToggleMergePartner(detailVersion, candidate.versionId)}
                                                    />
                                                    <span className='version-combine-option-tag'>{formatVersionTag(candidate)}</span>
                                                    <span className='version-combine-option-date'>{formatDateHourMinute(new Date(candidate.created))}</span>
                                                    {candidate.description && (
                                                        <span className='version-combine-option-desc'>{candidate.description}</span>
                                                    )}
                                                </label>
                                            )
                                        })}
                                    </div>
                                    <div className='version-combine-row'>
                                        {mergeValidation.valid ? (
                                            <NavLink
                                                to={`/products/${productId}/versions/${activeMergeVersions.map(v => v.versionId).join('+')}/merge`}
                                                className='button blue fill'
                                            >
                                                <MergeIcon/>
                                                <span>Open Combine Workspace ({activeMergeVersions.length})</span>
                                            </NavLink>
                                        ) : (
                                            <span className='version-guidance-note error'>
                                                {mergeValidation.reason || 'Select at least one compatible brick build to combine.'}
                                            </span>
                                        )}
                                    </div>
                                </>
                            )}
                        </section>
                    )}
                </div>

                <LegalFooter/>
            </div>
        )
    }

    return (
        <div className='version-list-pane'>
            <div className='header'>
                {hasUser ? (
                    canAuthor ? (
                        <>
                            <NavLink to={`/products/${productId}/versions/new/editor`} className='button green fill'>
                                <strong>New</strong> build
                            </NavLink>
                            <NavLink to={`/products/${productId}/versions/new/settings`} className='button green stroke'>
                                <strong>Upload</strong> model
                            </NavLink>
                        </>
                    ) : (
                        <a className='button green fill'>
                            <strong>New</strong> build <span className='badge'>requires role</span>
                        </a>
                    )
                ) : (
                    <NavLink to='/auth/email' className='button green fill'>
                        <strong>New</strong> build <span className='badge'>requires login</span>
                    </NavLink>
                )}
            </div>

            {orderedVersions.length === 0 ? (
                <div className='main center'>
                    <div>
                        {emptyStateIcon || <PartIcon className='version-empty-icon'/>}
                        <p>No builds yet. Start a new 3D brick build above!</p>
                    </div>
                </div>
            ) : (
                <div className='main'>
                    <div className='widget version_tree'>
                        {orderedVersions.map((curVers, curVersIdx) => {
                            const versionHue = color[curVers.versionId] ?? 240
                            const isSelected = contextVersionId === curVers.versionId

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
                                        role='button'
                                        tabIndex={0}
                                        data-version-id={curVers.versionId}
                                        aria-label={`Open version ${formatVersionTag(curVers)}`}
                                        className={`version${isSelected ? ' selected' : ''}`}
                                        onClick={() => onSelectVersion(curVers)}
                                        onKeyDown={event => {
                                            if (event.key === 'Enter' || event.key === ' ') {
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
                                                            const y1 = (hasNoSuccessors ? '1.5em' : '0')
                                                            const y2 = (hasNoPredecessors ? '1.5em' : '100%')
                                                            const stroke = hsl(color[tree[curVersIdx].before[number]])
                                                            return <line key={number} x1={x} y1={y1} x2={x} y2={y2} className='vertical' stroke={stroke}/>
                                                        })}
                                                        <line x1='1.5em' y1='1.5em' x2='100%' y2='1.5em' className='horizontal background' stroke={hsl(versionHue)}/>
                                                        <line x1='1.5em' y1='1.5em' x2='100%' y2='1.5em' className='horizontal foreground' stroke={hsl(versionHue)}/>
                                                        <circle cx='1.5em' cy='1.5em' r='0.5em' className='background'/>
                                                        <circle cx='1.5em' cy='1.5em' r='0.5em' className='foreground' fill={hsl(versionHue)}/>
                                                    </svg>
                                                ) : (
                                                    <svg width='2.5em' height='100%'>
                                                        <circle cx='1.25em' cy='1.5em' r='0.5em' className='foreground' fill={hsl(versionHue)}/>
                                                    </svg>
                                                )}
                                            </div>
                                        </div>
                                        <div className='text'>
                                            <div className='version-card-header'>
                                                <span className='version-number'>
                                                    <span>{formatVersionTag(curVers)}</span>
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
                                                    {curVers.description || 'Build snapshot'}
                                                </span>
                                            </div>
                                        </div>
                                        <span className='version-card-chevron' aria-hidden='true'>
                                            <ChevronRightIcon/>
                                        </span>
                                        <div className='model'>
                                            {renderPreview(curVers)}
                                        </div>
                                    </div>
                                </Fragment>
                            )
                        })}
                    </div>
                </div>
            )}

            {compareActive && compareVersionA && compareVersionB && (
                <div className='version-bottom-bar'>
                    <div className='version-compare-panel'>
                        <div className='version-selection-row'>
                            <span className='badge blue'>A: {formatVersionTag(compareVersionA)}</span>
                            <span className='version-arrow'>⇄</span>
                            <span className='badge green'>B: {formatVersionTag(compareVersionB)}</span>
                            <button type='button' className='version-mini-btn' onClick={onSwapCompare}>
                                Swap A ⇄ B
                            </button>
                            <button
                                type='button'
                                className='version-mini-btn active'
                                onClick={() => onSetCompareActive(false)}
                            >
                                Hide 3D Split
                            </button>
                            <button
                                type='button'
                                className='version-mini-btn'
                                onClick={() => {
                                    onSetCompareIds([])
                                    onSetCompareActive(false)
                                }}
                            >
                                Clear
                            </button>
                        </div>
                        {renderCompareSplitAndDelta()}
                    </div>
                </div>
            )}

            <LegalFooter/>
        </div>
    )
}
