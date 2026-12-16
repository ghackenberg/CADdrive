import { VersionRead } from 'productboard-common'
import { lookupPartCatalog } from 'productboard-fem'
import {
    parseUvrSubmodelName,
    UvrConstraintViolation,
    UvrFeatureNode,
    UvrFeaturePresence,
    UvrGroupLogic
} from 'productboard-ldraw'

export interface PlainPartMeta {
    label: string
    keywords: string
}

const CURATED_PART_META: Record<string, PlainPartMeta> = {
    '3005.dat': { label: '1×1 Brick', keywords: '1x1 1×1 brick block small pillar' },
    '3004.dat': { label: '1×2 Brick', keywords: '1x2 1×2 brick block wall' },
    '3622.dat': { label: '1×3 Brick', keywords: '1x3 1×3 brick block wall' },
    '3010.dat': { label: '1×4 Brick', keywords: '1x4 1×4 brick block beam' },
    '3009.dat': { label: '1×6 Brick', keywords: '1x6 1×6 brick block beam' },
    '3008.dat': { label: '1×8 Brick', keywords: '1x8 1×8 brick block long beam' },
    '3003.dat': { label: '2×2 Brick', keywords: '2x2 2×2 brick block cube pillar' },
    '3002.dat': { label: '2×3 Brick', keywords: '2x3 2×3 brick block' },
    '3001.dat': { label: '2×4 Brick', keywords: '2x4 2×4 brick block classic standard' },
    '2456.dat': { label: '2×6 Brick', keywords: '2x6 2×6 brick block long' },
    '3007.dat': { label: '2×8 Brick', keywords: '2x8 2×8 brick block bridge beam' },
    '2357.dat': { label: '2×2 Corner Brick', keywords: '2x2 corner angle brick wall' },
    '3062b.dat': { label: '1×1 Round Brick', keywords: '1x1 round cylinder pillar wheel' },
    '3062a.dat': { label: '1×1 Round Brick', keywords: '1x1 round cylinder pillar wheel' },
    '3941.dat': { label: '2×2 Round Brick', keywords: '2x2 round cylinder pillar wheel' },
    '6143.dat': { label: '2×2 Round Pillar', keywords: '2x2 round cylinder pillar wheel' },
    '3942c.dat': { label: '2×2 Cone', keywords: '2x2 cone nose rocket round tip' },
    '4589.dat': { label: '1×1 Cone', keywords: '1x1 cone nose tip' },
    '3024.dat': { label: '1×1 Plate', keywords: '1x1 plate flat thin' },
    '4073.dat': { label: '1×1 Round Plate', keywords: '1x1 round stud light dot' },
    '6141.dat': { label: '1×1 Stud Light', keywords: '1x1 round stud light dot' },
    '3023.dat': { label: '1×2 Plate', keywords: '1x2 plate flat thin' },
    '3623.dat': { label: '1×3 Plate', keywords: '1x3 plate flat thin' },
    '3710.dat': { label: '1×4 Plate', keywords: '1x4 plate flat thin bar' },
    '3666.dat': { label: '1×6 Plate', keywords: '1x6 plate flat thin bar' },
    '3460.dat': { label: '1×8 Plate', keywords: '1x8 plate flat thin bridge' },
    '3022.dat': { label: '2×2 Plate', keywords: '2x2 plate flat thin square' },
    '3021.dat': { label: '2×3 Plate', keywords: '2x3 plate flat thin' },
    '3020.dat': { label: '2×4 Plate', keywords: '2x4 plate flat thin' },
    '3795.dat': { label: '2×6 Plate', keywords: '2x6 plate flat thin' },
    '3034.dat': { label: '2×8 Plate', keywords: '2x8 plate flat thin wing arm' },
    '3031.dat': { label: '4×4 Plate', keywords: '4x4 plate base frame flat' },
    '3032.dat': { label: '4×6 Plate', keywords: '4x6 plate base frame flat' },
    '3035.dat': { label: '4×8 Plate', keywords: '4x8 plate base frame flat' },
    '3070b.dat': { label: '1×1 Flat Tile', keywords: '1x1 tile smooth flat top' },
    '3070a.dat': { label: '1×1 Flat Tile', keywords: '1x1 tile smooth flat top' },
    '3069b.dat': { label: '1×2 Flat Tile', keywords: '1x2 tile smooth flat top' },
    '3068b.dat': { label: '2×2 Flat Tile', keywords: '2x2 tile smooth flat camera cover' },
    '2431.dat': { label: '1×4 Flat Tile', keywords: '1x4 tile smooth flat trim' },
    '6636.dat': { label: '1×6 Flat Tile', keywords: '1x6 tile smooth flat trim' },
    '3040b.dat': { label: '1×2 Roof Slope', keywords: '1x2 slope roof wedge ramp' },
    '3039.dat': { label: '2×2 Roof Slope', keywords: '2x2 slope roof wedge ramp' },
    '3298.dat': { label: '2×3 Roof Slope', keywords: '2x3 slope roof wedge ramp' },
    '3037.dat': { label: '2×4 Roof Slope', keywords: '2x4 slope roof wedge ramp' },
    '54200.dat': { label: '1×1 Mini Slope', keywords: '1x1 slope cheese wedge roof' },
    '4624.dat': { label: 'Wheel Rim', keywords: 'wheel rim tire car' },
    '3641.dat': { label: 'Rubber Tire', keywords: 'tire wheel car' },
    '3811.dat': { label: '32×32 Baseplate', keywords: 'baseplate ground floor mat' }
}

export function getPlainPartLabel(partName?: string): string {
    if (!partName) {
        return 'Brick'
    }
    const normalized = partName.trim().toLowerCase()
    const baseName = normalized.split('/').pop() || normalized
    if (CURATED_PART_META[baseName]) {
        return CURATED_PART_META[baseName].label
    }
    const withDat = baseName.endsWith('.dat') ? baseName : `${baseName}.dat`
    if (CURATED_PART_META[withDat]) {
        return CURATED_PART_META[withDat].label
    }
    const catalog = lookupPartCatalog(partName)
    if (catalog) {
        const dims = `${catalog.dimx}×${catalog.dimy}`
        if (catalog.label.includes('cone')) {
            return `${dims} Cone`
        }
        if (catalog.label.includes('round')) {
            return catalog.category === 'flat' || catalog.dimz === 1 ? `${dims} Round Plate` : `${dims} Round Brick`
        }
        if (catalog.label.startsWith('tile')) {
            return `${dims} Flat Tile`
        }
        if (catalog.category === 'baseplate') {
            return `${dims} Baseplate`
        }
        if (catalog.category === 'flat' || catalog.dimz === 1) {
            return `${dims} Plate`
        }
        return `${dims} Brick`
    }
    const stripped = partName.replace(/\.dat$/i, '').replace(/\.ldr$/i, '').replace(/^pt_/i, '').replace(/^ft_/i, '').replace(/^ct_/i, '')
    return humanizeUvrIdentifier(stripped) || 'Brick'
}

export function getPlainPartSearchText(partName?: string): string {
    if (!partName) {
        return ''
    }
    const normalized = partName.trim().toLowerCase()
    const baseName = normalized.split('/').pop() || normalized
    const meta = CURATED_PART_META[baseName] || CURATED_PART_META[`${baseName}.dat`]
    const plain = getPlainPartLabel(partName).toLowerCase()
    return `${normalized} ${plain} ${plain.replace(/×/g, 'x')} ${meta?.keywords ?? ''}`
}

function toTitleCaseLabel(raw: string): string {
    const clean = raw
        .replace(/^_+|_+$/g, '')
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    if (!clean) {
        return ''
    }
    return clean.replace(/\b[a-z]/g, ch => ch.toUpperCase())
}

function stripTrailingParenGroup(raw: string): string {
    return raw.replace(/\s*\([^)]*\)\s*$/, '').trim()
}

export function humanizeUvrIdentifier(raw?: string): string {
    if (!raw) {
        return ''
    }
    const trimmed = raw.trim()
    if (!trimmed) {
        return ''
    }
    const parsed = parseUvrSubmodelName(trimmed)
    if (parsed.tier === 'configuration' || parsed.tier === 'constraint') {
        const cleanName = stripTrailingParenGroup(parsed.name)
        return toTitleCaseLabel(cleanName) || trimmed
    }
    if (parsed.tier === 'feature' || parsed.tier === 'part') {
        const cleanLabel = parsed.label.trim()
        return cleanLabel || trimmed
    }
    const clean = trimmed
        .replace(/\.(?:ldr|mpd|dat)$/i, '')
        .replace(/^(ct|ft_cst|ft|pt)_+/i, '')
    return toTitleCaseLabel(clean) || trimmed
}

export function formatModelGraphNodeName(rawName?: string): string {
    if (!rawName) {
        return ''
    }
    const trimmed = rawName.trim()
    if (!trimmed) {
        return ''
    }
    const strippedTags = trimmed
        .replace(/\s*\((?:EXCL|REQ):[^)]*\)/gi, '')
        .trim()
    const baseTarget = strippedTags || trimmed
    const normalized = baseTarget.toLowerCase()
    const fileBase = normalized.split('/').pop() || normalized
    const withDat = fileBase.endsWith('.dat') ? fileBase : `${fileBase}.dat`
    if (CURATED_PART_META[fileBase] || CURATED_PART_META[withDat] || lookupPartCatalog(baseTarget)) {
        return getPlainPartLabel(baseTarget)
    }
    return humanizeUvrIdentifier(trimmed) || baseTarget
}

export function humanizeUvrPresence(
    presence: UvrFeaturePresence,
    groupLogic?: UvrGroupLogic
): { badge: string; helper: string; tone: 'blue' | 'purple' | 'gray' } {
    if (groupLogic === 'xor') {
        return {
            badge: 'Pick 1',
            helper: 'Choose exactly one option from this group',
            tone: 'purple'
        }
    }
    if (groupLogic === 'or') {
        return {
            badge: 'Pick 1 or more',
            helper: 'Turn on one or more options',
            tone: 'blue'
        }
    }
    if (presence === 'mandatory') {
        return {
            badge: 'Always included',
            helper: 'Core part of every build',
            tone: 'blue'
        }
    }
    return {
        badge: 'Optional add-on',
        helper: 'Tap to add or remove',
        tone: 'gray'
    }
}

export interface PlainConstraintMessage {
    headline: string
    detail: string
    fixLabel?: string
    selectFeatureIds?: string[]
    deselectFeatureIds?: string[]
}

export function humanizeUvrViolation(
    violation: UvrConstraintViolation,
    featureById: Map<string, UvrFeatureNode>
): PlainConstraintMessage {
    const labelOf = (id: string): string => {
        const node = featureById.get(id)
        return node ? humanizeUvrIdentifier(node.label || node.submodelName || node.id) : humanizeUvrIdentifier(id)
    }

    if (violation.kind === 'mandatory_missing') {
        const missingId = violation.sourceFeatureId || violation.targetFeatureIds[0]
        if (missingId) {
            const target = labelOf(missingId)
            return {
                headline: `"${target}" is required`,
                detail: 'This core building block must stay turned on.',
                fixLabel: `Turn on ${target}`,
                selectFeatureIds: [missingId]
            }
        }
    }

    if (violation.kind === 'group_xor') {
        const parentName = violation.sourceFeatureId ? labelOf(violation.sourceFeatureId) : 'this group'
        const candidateIds = violation.targetFeatureIds.length > 0
            ? violation.targetFeatureIds
            : violation.conflictingFeatureIds
        if (candidateIds.length > 0) {
            const firstOption = labelOf(candidateIds[0])
            return {
                headline: `Pick 1 option for "${parentName}"`,
                detail: 'Only one option can be active here at the same time.',
                fixLabel: `Pick ${firstOption}`,
                selectFeatureIds: [candidateIds[0]],
                deselectFeatureIds: candidateIds.slice(1)
            }
        }
        return {
            headline: `Pick 1 option for "${parentName}"`,
            detail: 'Only one option can be active here at the same time.'
        }
    }

    if (violation.kind === 'group_or') {
        const parentName = violation.sourceFeatureId ? labelOf(violation.sourceFeatureId) : 'this group'
        const candidateIds = violation.targetFeatureIds.length > 0
            ? violation.targetFeatureIds
            : violation.conflictingFeatureIds
        if (candidateIds.length > 0) {
            const firstOption = labelOf(candidateIds[0])
            return {
                headline: `Pick at least 1 option for "${parentName}"`,
                detail: 'Choose one or more parts so this group is complete.',
                fixLabel: `Add ${firstOption}`,
                selectFeatureIds: [candidateIds[0]]
            }
        }
        return {
            headline: `Pick at least 1 option for "${parentName}"`,
            detail: 'Choose one or more parts so this group is complete.'
        }
    }

    if (violation.kind === 'local_req' && violation.sourceFeatureId && violation.targetFeatureIds.length > 0) {
        const source = labelOf(violation.sourceFeatureId)
        const requiredId = violation.targetFeatureIds[0]
        const required = labelOf(requiredId)
        return {
            headline: `${source} needs ${required}`,
            detail: `To build with ${source}, turn on ${required} as well.`,
            fixLabel: `Add ${required}`,
            selectFeatureIds: violation.targetFeatureIds
        }
    }

    const excludeIds = violation.conflictingFeatureIds.length > 0
        ? violation.conflictingFeatureIds
        : violation.targetFeatureIds
    if (violation.kind === 'local_excl' && violation.sourceFeatureId && excludeIds.length > 0) {
        const source = labelOf(violation.sourceFeatureId)
        const conflictId = excludeIds[0]
        const conflict = labelOf(conflictId)
        return {
            headline: `${source} can't mix with ${conflict}`,
            detail: 'These two parts do not fit together at the same time.',
            fixLabel: `Remove ${conflict}`,
            deselectFeatureIds: excludeIds
        }
    }

    const combinedIds = Array.from(new Set([
        ...(violation.sourceFeatureId ? [violation.sourceFeatureId] : []),
        ...violation.targetFeatureIds,
        ...violation.conflictingFeatureIds
    ]))
    const related = combinedIds.map(labelOf)
    if (violation.targetFeatureIds.length > 0) {
        const needed = labelOf(violation.targetFeatureIds[0])
        return {
            headline: related.length >= 2
                ? `${related[0]} & ${related[1]} need matching parts`
                : `Add ${needed} so your design fits together`,
            detail: `Rule check: turn on ${needed} to make every part click cleanly.`,
            fixLabel: `Add ${needed}`,
            selectFeatureIds: [violation.targetFeatureIds[0]]
        }
    }
    if (violation.conflictingFeatureIds.length > 0) {
        const removeId = violation.conflictingFeatureIds[violation.conflictingFeatureIds.length - 1]
        const removeLabel = labelOf(removeId)
        return {
            headline: related.length >= 2
                ? `${related[0]} & ${related[1]} don't fit together yet`
                : 'Some chosen parts don\'t fit together yet',
            detail: `Removing ${removeLabel} makes the selected parts fit cleanly.`,
            fixLabel: `Remove ${removeLabel}`,
            deselectFeatureIds: [removeId]
        }
    }
    return {
        headline: related.length >= 2
            ? `${related[0]} & ${related[1]} don't fit together yet`
            : 'Some chosen parts don\'t fit together yet',
        detail: related.length >= 2
            ? `Adjust ${related.join(' or ')} so every part clicks together cleanly.`
            : 'Check the highlighted part cards to make all blocks compatible.'
    }
}

export function deriveIdeaPathLabel(version: VersionRead, allVersions: VersionRead[]): string {
    const desc = (version.description || '').trim()
    if (version.baseVersionIds && version.baseVersionIds.length >= 2) {
        return 'Combined Idea'
    }
    const roots = allVersions.filter(v => !v.baseVersionIds || v.baseVersionIds.length === 0)
    if (roots.length > 0 && roots[0].versionId === version.versionId) {
        return 'Main Line'
    }
    let cursor: VersionRead | undefined = version
    const visited = new Set<string>()
    while (cursor && cursor.baseVersionIds && cursor.baseVersionIds.length === 1 && !visited.has(cursor.versionId)) {
        visited.add(cursor.versionId)
        const parentId = cursor.baseVersionIds[0]
        const childrenOfParent = allVersions.filter(v => v.baseVersionIds && v.baseVersionIds.includes(parentId))
        if (childrenOfParent.length > 1) {
            const labelText = (cursor.description || '').trim()
            if (labelText.length > 0) {
                const short = labelText.length > 22 ? `${labelText.slice(0, 22).trim()}…` : labelText
                return `Idea: ${short}`
            }
            return `Idea #${childrenOfParent.findIndex(c => c.versionId === cursor?.versionId) + 1}`
        }
        cursor = allVersions.find(v => v.versionId === parentId)
    }
    if (desc.toLowerCase().includes('merge')) {
        return 'Combined Idea'
    }
    return 'Main Line'
}

export function humanizeOperationType(opType: string): string {
    switch (opType) {
        case 'insert':
            return 'Added brick'
        case 'delete':
            return 'Removed brick'
        case 'move':
            return 'Moved brick'
        case 'rotate':
            return 'Turned brick'
        case 'color change':
            return 'Changed color'
        case 'reparent':
            return 'Moved in tree'
        case 'submodel':
            return 'Updated group'
        case 'constraint':
            return 'Updated rule'
        case 'variant':
            return 'Updated variant'
        case 'select':
            return 'Selected brick'
        default:
            return humanizeUvrIdentifier(opType) || 'Updated build'
    }
}

export function formatFriendlyOperationSummary(
    opType: string,
    partNames: string[],
    partCount?: number
): string {
    const verb = humanizeOperationType(opType)
    if (partNames.length === 0) {
        if (partCount && partCount > 1) {
            return `${verb} (${partCount} bricks)`
        }
        return verb
    }
    const cleanNames = Array.from(new Set(partNames.map(name => getPlainPartLabel(name))))
    if (cleanNames.length === 1) {
        return `${verb}: ${cleanNames[0]}${partCount && partCount > 1 ? ` (×${partCount})` : ''}`
    }
    return `${verb}: ${cleanNames.slice(0, 2).join(', ')}${cleanNames.length > 2 ? ` +${cleanNames.length - 2}` : ''}`
}

export function humanizeGlobalConstraintExpr(
    expression: string,
    featureById: Map<string, UvrFeatureNode>
): string {
    const trimmed = expression.trim()
    if (!trimmed) {
        return ''
    }
    const labelOf = (rawId: string): string => {
        const key = rawId.trim().toLowerCase()
        const node = featureById.get(key) || featureById.get(rawId.trim())
        return node ? humanizeUvrIdentifier(node.label || node.submodelName || node.id) : humanizeUvrIdentifier(rawId)
    }

    const impliesNotMatch = trimmed.match(/^(ft_[a-z0-9_]+)\s*->\s*!\s*(ft_[a-z0-9_]+)$/i)
    if (impliesNotMatch) {
        return `${labelOf(impliesNotMatch[1])} can't mix with ${labelOf(impliesNotMatch[2])}`
    }

    const nandMatch = trimmed.match(/^!\s*\(\s*(ft_[a-z0-9_]+)\s*&\s*(ft_[a-z0-9_]+)\s*\)$/i)
    if (nandMatch) {
        return `${labelOf(nandMatch[1])} can't mix with ${labelOf(nandMatch[2])}`
    }

    const impliesMatch = trimmed.match(/^(ft_[a-z0-9_]+)\s*->\s*(ft_[a-z0-9_]+)$/i)
    if (impliesMatch) {
        return `${labelOf(impliesMatch[1])} needs ${labelOf(impliesMatch[2])}`
    }

    return trimmed
        .replace(/ft_[a-z0-9_]+/gi, token => labelOf(token))
        .replace(/<->/g, ' always matches ')
        .replace(/->/g, ' needs ')
        .replace(/&/g, ' and ')
        .replace(/\|/g, ' or ')
        .replace(/!/g, 'not ')
        .replace(/\s+/g, ' ')
        .trim()
}

export function getPlainModelTypeLabel(modelType: string | null | undefined): string {
    const normalized = (modelType || '').toLowerCase()
    if (normalized === 'ldraw-model' || normalized === 'ldr' || normalized === 'mpd') {
        return 'Brick Model'
    }
    if (normalized === 'stp' || normalized === 'step') {
        return 'STEP Model'
    }
    if (normalized === 'stl') {
        return 'STL Model'
    }
    if (normalized === 'glb' || normalized === 'gltf') {
        return 'GLB Model'
    }
    if (normalized === 'fcstd') {
        return 'FreeCAD Model'
    }
    if (normalized === 'fbx' || normalized === 'dae' || normalized === 'ply') {
        return `${normalized.toUpperCase()} Model`
    }
    return '3D Model'
}
