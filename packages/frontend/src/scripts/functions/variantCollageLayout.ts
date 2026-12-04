import { Box3, Group, Vector3 } from 'three'

import {
    CustomLDrawDocument,
    CustomLDrawModel,
    deriveUvrVariant,
    parseUvrModel
} from 'productboard-ldraw'

import { humanizeUvrIdentifier } from './plainLabels'

export interface VariantCollageEntry {
    id: string
    name: string
    displayName: string
    submodelName: string
    requiredFeatures: string[]
    derivedDocument: CustomLDrawDocument
}

export interface CollageGroupInput {
    id: string
    name: string
    displayName: string
    group: Group
}

export interface PlacedVariantBounds {
    id: string
    name: string
    displayName: string
    minX: number
    maxX: number
    minY: number
    maxY: number
    minZ: number
    maxZ: number
    width: number
    height: number
    depth: number
}

export interface CollageLayoutResult {
    cols: number
    rows: number
    gap: number
    placed: PlacedVariantBounds[]
    totalBounds: {
        minX: number
        maxX: number
        minY: number
        maxY: number
        minZ: number
        maxZ: number
    }
}

export function deriveAllUvrVariantEntries(input: CustomLDrawModel | string): VariantCollageEntry[] {
    const uvrModel = parseUvrModel(input)
    if (!uvrModel.isUvrModel || uvrModel.configurations.length < 2) {
        return []
    }

    const entries: VariantCollageEntry[] = []
    for (const cfg of uvrModel.configurations) {
        const rawName = (cfg.name || '').trim()
        if (!rawName) {
            continue
        }
        const displayName = humanizeUvrIdentifier(rawName) || rawName
        const derivation = deriveUvrVariant(uvrModel, cfg.id, { allowInvalid: true })
        entries.push({
            id: cfg.id,
            name: rawName,
            displayName,
            submodelName: cfg.submodelName,
            requiredFeatures: [...cfg.requiredFeatures],
            derivedDocument: derivation.derivedDocument
        })
    }

    return entries.length >= 2 ? entries : []
}

interface MeasuredVariantGroup {
    item: CollageGroupInput
    empty: boolean
    center: Vector3
    minY: number
    width: number
    height: number
    depth: number
    targetX: number
    targetZ: number
}

export function arrangeVariantCollageGroups(items: CollageGroupInput[]): CollageLayoutResult {
    const count = items.length
    if (count === 0) {
        return {
            cols: 0,
            rows: 0,
            gap: 0,
            placed: [],
            totalBounds: {
                minX: 0,
                maxX: 0,
                minY: 0,
                maxY: 0,
                minZ: 0,
                maxZ: 0
            }
        }
    }

    const measured: MeasuredVariantGroup[] = items.map(item => {
        item.group.position.set(0, 0, 0)
        item.group.updateMatrixWorld(true)
        const box = new Box3().setFromObject(item.group)
        if (box.isEmpty()) {
            return {
                item,
                empty: true,
                center: new Vector3(0, 10, 0),
                minY: 0,
                width: 40,
                height: 20,
                depth: 40,
                targetX: 0,
                targetZ: 0
            }
        }
        const size = box.getSize(new Vector3())
        const center = box.getCenter(new Vector3())
        return {
            item,
            empty: false,
            center,
            minY: box.min.y,
            width: Math.max(size.x, 1),
            height: Math.max(size.y, 1),
            depth: Math.max(size.z, 1),
            targetX: 0,
            targetZ: 0
        }
    })

    const cols = count <= 2 ? count : Math.ceil(Math.sqrt(count))
    const rows = Math.ceil(count / cols)
    const maxFootprint = measured.reduce((maxVal, entry) => Math.max(maxVal, entry.width, entry.depth), 40)
    const gap = Math.max(32, maxFootprint * 0.35)

    const colWidths = new Array<number>(cols).fill(0)
    const rowDepths = new Array<number>(rows).fill(0)

    measured.forEach((entry, index) => {
        const row = Math.floor(index / cols)
        const col = index % cols
        colWidths[col] = Math.max(colWidths[col], entry.width)
        rowDepths[row] = Math.max(rowDepths[row], entry.depth)
    })

    const totalColWidth = colWidths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, cols - 1)
    const totalRowDepth = rowDepths.reduce((sum, d) => sum + d, 0) + gap * Math.max(0, rows - 1)

    const colCenterX: number[] = []
    let cursorX = -totalColWidth / 2
    for (let col = 0; col < cols; col++) {
        colCenterX.push(cursorX + colWidths[col] / 2)
        cursorX += colWidths[col] + gap
    }

    const rowCenterZ: number[] = []
    let cursorZ = -totalRowDepth / 2
    for (let row = 0; row < rows; row++) {
        rowCenterZ.push(cursorZ + rowDepths[row] / 2)
        cursorZ += rowDepths[row] + gap
    }

    for (let row = 0; row < rows; row++) {
        const startIdx = row * cols
        const rowSlice = measured.slice(startIdx, startIdx + cols)
        if (rowSlice.length === cols) {
            rowSlice.forEach((entry, col) => {
                entry.targetX = colCenterX[col]
                entry.targetZ = rowCenterZ[row]
            })
        } else {
            const rowWidth = rowSlice.reduce((sum, entry) => sum + entry.width, 0) + gap * Math.max(0, rowSlice.length - 1)
            let rowCursorX = -rowWidth / 2
            for (const entry of rowSlice) {
                entry.targetX = rowCursorX + entry.width / 2
                entry.targetZ = rowCenterZ[row]
                rowCursorX += entry.width + gap
            }
        }
    }

    let overallMinX = Infinity
    let overallMaxX = -Infinity
    let overallMinZ = Infinity
    let overallMaxZ = -Infinity

    for (const entry of measured) {
        const halfW = entry.width / 2
        const halfD = entry.depth / 2
        overallMinX = Math.min(overallMinX, entry.targetX - halfW)
        overallMaxX = Math.max(overallMaxX, entry.targetX + halfW)
        overallMinZ = Math.min(overallMinZ, entry.targetZ - halfD)
        overallMaxZ = Math.max(overallMaxZ, entry.targetZ + halfD)
    }

    const shiftX = Number.isFinite(overallMinX) ? -(overallMinX + overallMaxX) / 2 : 0
    const shiftZ = Number.isFinite(overallMinZ) ? -(overallMinZ + overallMaxZ) / 2 : 0

    let totalMinX = Infinity
    let totalMaxX = -Infinity
    let totalMinY = Infinity
    let totalMaxY = -Infinity
    let totalMinZ = Infinity
    let totalMaxZ = -Infinity

    const placed: PlacedVariantBounds[] = measured.map(entry => {
        const finalTargetX = entry.targetX + shiftX
        const finalTargetZ = entry.targetZ + shiftZ
        entry.item.group.position.set(
            finalTargetX - entry.center.x,
            -entry.minY,
            finalTargetZ - entry.center.z
        )
        entry.item.group.updateMatrixWorld(true)

        let minX = finalTargetX - entry.width / 2
        let maxX = finalTargetX + entry.width / 2
        let minY = 0
        let maxY = entry.height
        let minZ = finalTargetZ - entry.depth / 2
        let maxZ = finalTargetZ + entry.depth / 2

        if (!entry.empty) {
            const finalBox = new Box3().setFromObject(entry.item.group)
            if (!finalBox.isEmpty()) {
                minX = finalBox.min.x
                maxX = finalBox.max.x
                minY = finalBox.min.y
                maxY = finalBox.max.y
                minZ = finalBox.min.z
                maxZ = finalBox.max.z
            }
        }

        totalMinX = Math.min(totalMinX, minX)
        totalMaxX = Math.max(totalMaxX, maxX)
        totalMinY = Math.min(totalMinY, minY)
        totalMaxY = Math.max(totalMaxY, maxY)
        totalMinZ = Math.min(totalMinZ, minZ)
        totalMaxZ = Math.max(totalMaxZ, maxZ)

        return {
            id: entry.item.id,
            name: entry.item.name,
            displayName: entry.item.displayName,
            minX,
            maxX,
            minY,
            maxY,
            minZ,
            maxZ,
            width: maxX - minX,
            height: maxY - minY,
            depth: maxZ - minZ
        }
    })

    return {
        cols,
        rows,
        gap,
        placed,
        totalBounds: {
            minX: totalMinX,
            maxX: totalMaxX,
            minY: totalMinY,
            maxY: totalMaxY,
            minZ: totalMinZ,
            maxZ: totalMaxZ
        }
    }
}
