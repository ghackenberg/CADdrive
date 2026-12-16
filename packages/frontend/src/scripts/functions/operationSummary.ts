import { Object3D } from 'three'

import { VersionRead } from 'productboard-common'
import {
    AbstractOperation,
    ColorOperation,
    ConstraintOperation,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    DeleteOperation,
    findVersionForOperation,
    formatSemVer,
    InsertOperation,
    MergeStep,
    MoveOperation,
    ReparentOperation,
    RotateOperation,
    SubmodelOperation,
    VariantOperation,
    VersionLike
} from 'productboard-ldraw'

import {
    formatFriendlyOperationSummary,
    getPlainPartLabel
} from './plainLabels'
import { ResolvedTheme } from '../contexts/Theme'

const LDRAW_COLOR_LABELS: Record<string, string> = {
    '0': 'Black',
    '1': 'Blue',
    '2': 'Green',
    '3': 'Dark Turquoise',
    '4': 'Red',
    '5': 'Dark Pink',
    '6': 'Brown',
    '7': 'Light Gray',
    '8': 'Dark Gray',
    '9': 'Light Blue',
    '10': 'Bright Green',
    '11': 'Light Turquoise',
    '12': 'Salmon',
    '13': 'Pink',
    '14': 'Yellow',
    '15': 'White',
    '16': 'Default',
    '17': 'Light Green',
    '18': 'Light Yellow',
    '19': 'Tan',
    '20': 'Light Violet',
    '22': 'Purple',
    '25': 'Orange',
    '26': 'Magenta',
    '27': 'Lime',
    '28': 'Dark Tan',
    '29': 'Bright Pink',
    '70': 'Reddish Brown',
    '71': 'Light Bluish Gray',
    '72': 'Dark Bluish Gray',
    '73': 'Medium Blue',
    '74': 'Medium Green',
    '85': 'Dark Purple',
    '191': 'Bright Light Orange',
    '212': 'Bright Light Blue',
    '320': 'Dark Red',
    '484': 'Dark Orange'
}

export function formatLDrawColorLabel(colorCode?: string | null): string {
    if (!colorCode) {
        return 'Default'
    }
    const trimmed = String(colorCode).trim()
    return LDRAW_COLOR_LABELS[trimmed] || `Color #${trimmed}`
}

function registerDocPartsIntoMap(doc: CustomLDrawDocument | null | undefined, map: Map<string, string>): void {
    if (!doc) {
        return
    }
    const register = (parts: readonly CustomLDrawModelPart[]) => {
        for (const part of parts) {
            if (part.id && (part.name || part.submodel)) {
                map.set(part.id, part.name || part.submodel || '')
            }
        }
    }
    register(doc.parts)
    for (const sub of doc.submodels) {
        register(sub.parts)
    }
}

export function buildPartNameIndex(
    stepsOrOperations: readonly (MergeStep | AbstractOperation)[],
    referenceDocs?: CustomLDrawDocument | readonly (CustomLDrawDocument | null | undefined)[] | null
): Map<string, string> {
    const map = new Map<string, string>()
    if (Array.isArray(referenceDocs)) {
        for (const doc of referenceDocs) {
            registerDocPartsIntoMap(doc, map)
        }
    } else if (referenceDocs) {
        registerDocPartsIntoMap(referenceDocs as CustomLDrawDocument, map)
    }

    for (const entry of stepsOrOperations) {
        const op = 'operation' in entry ? entry.operation : entry
        if (op.type === 'insert') {
            const ins = op as InsertOperation
            for (let i = 0; i < ins.id.length; i++) {
                if (ins.id[i] && ins.part[i]) {
                    map.set(ins.id[i], ins.part[i])
                }
            }
        } else if (op.type === 'delete') {
            const del = op as DeleteOperation
            for (let i = 0; i < del.id.length; i++) {
                const snap = del.snapshots?.[i]
                const candidate = snap?.submodel || snap?.name || del.part[i]
                if (del.id[i] && candidate) {
                    map.set(del.id[i], candidate)
                }
            }
        }
    }

    return map
}

export function collectScenePartNameIndex(
    root: Object3D | null | undefined,
    seed?: ReadonlyMap<string, string>
): Map<string, string> {
    const map = new Map<string, string>(seed ? Array.from(seed.entries()) : [])
    if (!root) {
        return map
    }
    root.traverse(obj => {
        if (obj.name === 'manipulator' || obj.name === 'box') {
            return
        }
        const id = obj.userData?.['id']
        if (typeof id === 'string' && id.length > 0) {
            const candidate =
                typeof obj.userData?.['submodel'] === 'string' && obj.userData['submodel'].length > 0
                    ? String(obj.userData['submodel'])
                    : obj.name
            if (candidate && candidate !== id) {
                map.set(id, candidate)
            }
        }
    })
    return map
}

export function resolveOperationPartNames(
    op: AbstractOperation,
    partNameIndex: ReadonlyMap<string, string>
): string[] {
    const names: string[] = []
    const pushUnique = (raw?: string | null) => {
        if (!raw) {
            return
        }
        const trimmed = raw.trim()
        if (!trimmed) {
            return
        }
        names.push(trimmed)
    }

    if (op.type === 'insert') {
        const ins = op as InsertOperation
        for (let i = 0; i < ins.id.length; i++) {
            pushUnique(ins.part[i] || partNameIndex.get(ins.id[i]))
        }
    } else if (op.type === 'delete') {
        const del = op as DeleteOperation
        for (let i = 0; i < del.id.length; i++) {
            const snap = del.snapshots?.[i]
            pushUnique(snap?.submodel || snap?.name || del.part[i] || partNameIndex.get(del.id[i]))
        }
    } else {
        for (const id of op.getIds()) {
            pushUnique(partNameIndex.get(id))
        }
    }

    return names
}

function formatSignedDelta(value: number): string {
    const rounded = Math.round(value)
    if (rounded === 0) {
        return '0'
    }
    return rounded > 0 ? `+${rounded}` : `${rounded}`
}

export function resolveOperationDeltaDetail(op: AbstractOperation): string {
    if (op.type === 'color change') {
        const col = op as ColorOperation
        const prevCodes = Array.from(new Set((col.oldcolor || []).filter(Boolean)))
        const nextLabel = formatLDrawColorLabel(col.newcolor)
        if (prevCodes.length === 1) {
            return `${formatLDrawColorLabel(prevCodes[0])} → ${nextLabel}`
        }
        return `New color: ${nextLabel}`
    }
    if (op.type === 'move') {
        const mov = op as MoveOperation
        const dx = Math.round(mov.movement?.x ?? 0)
        const dy = Math.round(mov.movement?.y ?? 0)
        const dz = Math.round(mov.movement?.z ?? 0)
        if (dx === 0 && dy === 0 && dz === 0) {
            return 'Position adjusted'
        }
        return `Shift X ${formatSignedDelta(dx)}, Y ${formatSignedDelta(dy)}, Z ${formatSignedDelta(dz)}`
    }
    if (op.type === 'rotate') {
        const rot = op as RotateOperation
        const deg = Math.round(((rot.rotation ?? 0) * 180) / Math.PI)
        return `Turned ${deg >= 0 ? `+${deg}` : deg}°`
    }
    if (op.type === 'insert') {
        const ins = op as InsertOperation
        const firstColor = ins.color?.[0]
        const firstPos = ins.position?.[0]
        const colorPart = firstColor && firstColor !== '16' ? formatLDrawColorLabel(firstColor) : undefined
        const posPart = firstPos
            ? `at (${Math.round(firstPos.x)}, ${Math.round(firstPos.y)}, ${Math.round(firstPos.z)})`
            : undefined
        return [colorPart, posPart].filter(Boolean).join(' · ') || 'Added to model'
    }
    if (op.type === 'delete') {
        return 'Removed from build'
    }
    if (op.type === 'reparent') {
        const rep = op as ReparentOperation
        const count = rep.id?.length ?? 0
        const uniqueTargets = new Set((rep.newParentIds || []).map(p => p || 'root'))
        if (uniqueTargets.size === 1) {
            const onlyTarget = rep.newParentIds?.[0]
            return onlyTarget ? `Moved into group (${count})` : `Moved to root (${count})`
        }
        return count > 0 ? `Restructured (${count} items)` : 'Restructured tree'
    }
    if (op.type === 'submodel') {
        const sub = op as SubmodelOperation
        if (sub.action === 'insert') return 'Added hierarchy node'
        if (sub.action === 'delete') return 'Removed hierarchy node'
        if (sub.action === 'rename') return 'Renamed hierarchy node'
        return 'Updated hierarchy node'
    }
    if (op.type === 'constraint') {
        const cst = op as ConstraintOperation
        return cst.scope === 'global' ? 'Global rule updated' : 'Local rule updated'
    }
    if (op.type === 'variant') {
        const varOp = op as VariantOperation
        return varOp.action === 'delete' ? 'Removed named variant' : 'Saved named variant'
    }
    return 'Updated build'
}

export interface PlainOperationSummary {
    headline: string
    detail: string
    partLabels: string[]
}

export function resolveOperationPlainSummary(
    op: AbstractOperation,
    partNameIndex: ReadonlyMap<string, string>
): PlainOperationSummary {
    const rawPartNames = resolveOperationPartNames(op, partNameIndex)
    const partCount = op.getIds().length
    const headline = formatFriendlyOperationSummary(op.type, rawPartNames, partCount)
    const detail = resolveOperationDeltaDetail(op)
    const partLabels = Array.from(new Set(rawPartNames.map(name => getPlainPartLabel(name))))
    return {
        headline,
        detail,
        partLabels: partLabels.length > 0 ? partLabels : [partCount > 1 ? `${partCount} bricks` : 'Brick']
    }
}

export function formatVersionSemVerLabel(
    operationVersionId: string | null | undefined,
    versions: readonly VersionLike[] | undefined,
    fallback = 'Merged'
): string {
    if (!operationVersionId) {
        return fallback
    }
    if (versions && versions.length > 0) {
        const matched = findVersionForOperation(operationVersionId, [...versions])
        if (matched) {
            return `v${formatSemVer(matched)}`
        }
    }
    if (/^\d+\.\d+\.\d+$/.test(operationVersionId.trim())) {
        return `v${operationVersionId.trim()}`
    }
    return fallback
}

export function resolveVersionColorHSL(
    versionId: string | null | undefined,
    colorMap: { [versionId: string]: number } | undefined,
    versions: readonly VersionLike[] | undefined
): string {
    if (!versionId || versionId === 'new') {
        return '#475569'
    }
    const matched = findVersionForOperation(versionId, versions ? [...versions] : undefined)
    const hue = matched && colorMap ? colorMap[matched.versionId] : undefined
    return hue !== undefined ? `hsl(${hue}, 50%, 50%)` : '#64748b'
}

export function resolveVersionIndicatorColor(
    color: string,
    theme: ResolvedTheme = 'light'
): string {
    if (theme !== 'dark') {
        return color
    }
    const trimmed = color.trim()
    if (trimmed === '#475569' || trimmed === '#64748b') {
        return '#94a3b8'
    }
    const hslMatch = /^hsl\(\s*([+-]?\d+(?:\.\d+)?)\s*,/i.exec(trimmed)
    if (hslMatch) {
        return `hsl(${hslMatch[1]}, 58%, 62%)`
    }
    return color
}

export type HistoryStepStatus = 'applied' | 'selected' | 'future'

export interface HistoryOperationEntry {
    operation: AbstractOperation
    index: number
    stepNumber: number
    status: HistoryStepStatus
    isSelected: boolean
    isFuture: boolean
}

export interface HistoryVersionGroup {
    key: string
    versionId: string | null
    version?: VersionRead
    isDraft: boolean
    versionLabel: string
    description?: string
    color: string
    entries: HistoryOperationEntry[]
    containsSelected: boolean
    hasFutureSteps: boolean
}

function normalizeHistoryVersionId(versionId: string | null | undefined): string | null {
    if (!versionId || versionId === 'new') {
        return null
    }
    return versionId
}

export function groupHistoryOperationsByVersion(
    operations: readonly AbstractOperation[],
    versions: readonly VersionRead[] | undefined,
    versionColors: { [versionId: string]: number },
    effectiveOperationIndex: number
): HistoryVersionGroup[] {
    const versionList = versions ? [...versions] : undefined
    const groupsChronological: HistoryVersionGroup[] = []
    let currentToken: string | null = null
    let currentGroup: HistoryVersionGroup | null = null
    let visibleCounter = 0

    for (let index = 0; index < operations.length; index++) {
        const operation = operations[index]
        if (operation.type === 'select') {
            continue
        }

        visibleCounter += 1
        const isSelected = effectiveOperationIndex >= 0 && effectiveOperationIndex === index
        const isFuture = effectiveOperationIndex < 0 || index > effectiveOperationIndex
        const status: HistoryStepStatus = isSelected ? 'selected' : (isFuture ? 'future' : 'applied')

        const entry: HistoryOperationEntry = {
            operation,
            index,
            stepNumber: visibleCounter,
            status,
            isSelected,
            isFuture
        }

        const rawVersionId = normalizeHistoryVersionId(operation.versionId)
        const matchedVersion = rawVersionId
            ? findVersionForOperation(rawVersionId, versionList)
            : undefined
        const token = rawVersionId === null
            ? '__draft__'
            : (matchedVersion ? `ver:${matchedVersion.versionId}` : `raw:${rawVersionId}`)

        if (!currentGroup || currentToken !== token) {
            const isDraft = rawVersionId === null
            const versionLabel = isDraft
                ? 'Draft'
                : formatVersionSemVerLabel(rawVersionId, versionList, 'Snapshot')
            const description = isDraft
                ? 'Unsaved steps'
                : (matchedVersion?.description?.trim() || undefined)

            currentToken = token
            currentGroup = {
                key: `${token}:${groupsChronological.length}`,
                versionId: matchedVersion?.versionId ?? rawVersionId,
                version: matchedVersion,
                isDraft,
                versionLabel,
                description,
                color: resolveVersionColorHSL(rawVersionId, versionColors, versionList),
                entries: [entry],
                containsSelected: isSelected,
                hasFutureSteps: isFuture
            }
            groupsChronological.push(currentGroup)
        } else {
            currentGroup.entries.push(entry)
            if (isSelected) {
                currentGroup.containsSelected = true
            }
            if (isFuture) {
                currentGroup.hasFutureSteps = true
            }
        }
    }

    return groupsChronological
        .reverse()
        .map(group => ({
            ...group,
            entries: [...group.entries].reverse()
        }))
}
