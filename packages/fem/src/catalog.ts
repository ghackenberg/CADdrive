import {
    FemPartInput,
    FemVec3,
    LEN_LDU,
    Matrix3RowMajor,
    NUM_LDU_X,
    NUM_LDU_Y,
    NUM_LDU_Z,
    PartCatalogEntry,
    PartCategory,
    ResolvedPartSpec,
    SEG_LEN_X_MM,
    SEG_LEN_Y_MM,
    SEG_LEN_Z_MM
} from './types'

function createCatalogEntry(
    id: string,
    dimx: number,
    dimy: number,
    dimz: number,
    label: string,
    category: PartCategory,
    hasTopStuds = true,
    price = 0
): PartCatalogEntry {
    return {
        id,
        datName: `${id}.dat`,
        dimx,
        dimy,
        dimz,
        label,
        category,
        hasTopStuds,
        price
    }
}

export const PART_CATALOG_LIST: ReadonlyArray<PartCatalogEntry> = [
    // Bricks from PartPaletteDrawer DEFAULT_PART_BLOCKS & CADdrive-python parts.lib
    createCatalogEntry('3005', 1, 1, 3, 'brick1x1', 'brick'),
    createCatalogEntry('3004', 2, 1, 3, 'brick2x1', 'brick'),
    createCatalogEntry('3065', 2, 1, 3, 'brick2x1', 'brick'),
    createCatalogEntry('3622', 3, 1, 3, 'brick3x1', 'brick'),
    createCatalogEntry('3010', 4, 1, 3, 'brick4x1', 'brick'),
    createCatalogEntry('3009', 6, 1, 3, 'brick6x1', 'brick'),
    createCatalogEntry('3008', 8, 1, 3, 'brick8x1', 'brick'),
    createCatalogEntry('6111', 10, 1, 3, 'brick10x1', 'brick'),
    createCatalogEntry('6112', 12, 1, 3, 'brick12x1', 'brick'),
    createCatalogEntry('2465', 16, 1, 3, 'brick16x1', 'brick'),
    createCatalogEntry('3003', 2, 2, 3, 'brick2x2', 'brick', true, 50),
    createCatalogEntry('3002', 3, 2, 3, 'brick3x2', 'brick'),
    createCatalogEntry('3001', 4, 2, 3, 'brick4x2', 'brick', true, 40),
    createCatalogEntry('2456', 6, 2, 3, 'brick6x2', 'brick', true, 100),
    createCatalogEntry('3007', 8, 2, 3, 'brick8x2', 'brick', true, 200),
    createCatalogEntry('3006', 10, 2, 3, 'brick10x2', 'brick', true, 0),
    createCatalogEntry('2356', 6, 4, 3, 'brick6x4', 'brick'),
    createCatalogEntry('6212', 10, 4, 3, 'brick10x4', 'brick'),
    createCatalogEntry('4202', 12, 4, 3, 'brick12x4', 'brick'),
    createCatalogEntry('4201', 8, 8, 3, 'brick8x8', 'brick'),
    createCatalogEntry('4204', 16, 8, 3, 'brick16x8', 'brick'),
    createCatalogEntry('30072', 24, 12, 3, 'brick24x12', 'brick', true, 0),
    createCatalogEntry('43802', 8, 8, 3, 'brick8x8', 'brick', true, 0),

    // Round bricks, cones & plates from PartPaletteDrawer DEFAULT_PART_BLOCKS
    createCatalogEntry('3062b', 1, 1, 3, 'brick1x1round', 'round'),
    createCatalogEntry('6141', 1, 1, 1, 'plate1x1round', 'round'),
    createCatalogEntry('6177', 8, 8, 1, 'plate8x8round', 'round'),
    createCatalogEntry('3942b', 2, 2, 6, 'cone2x2x2', 'round'),
    createCatalogEntry('3943b', 4, 4, 6, 'cone4x4x2', 'round'),
    createCatalogEntry('4150', 2, 2, 1, 'tile2x2round', 'round', false),

    // Plates & tiles from PartPaletteDrawer DEFAULT_PART_BLOCKS & CADdrive-python
    createCatalogEntry('3024', 1, 1, 1, 'plate1x1', 'flat'),
    createCatalogEntry('3023', 2, 1, 1, 'plate2x1', 'flat'),
    createCatalogEntry('3023b', 2, 1, 1, 'plate2x1', 'flat'),
    createCatalogEntry('3623', 3, 1, 1, 'plate3x1', 'flat'),
    createCatalogEntry('3710', 4, 1, 1, 'plate4x1', 'flat'),
    createCatalogEntry('3022', 2, 2, 1, 'plate2x2', 'flat'),
    createCatalogEntry('3021', 3, 2, 1, 'plate3x2', 'flat'),
    createCatalogEntry('3020', 4, 2, 1, 'plate4x2', 'flat'),
    createCatalogEntry('3034', 8, 2, 1, 'plate8x2', 'flat'),
    createCatalogEntry('3832', 10, 2, 1, 'plate10x2', 'flat'),
    createCatalogEntry('3070a', 1, 1, 1, 'tile1x1', 'flat', false),
    createCatalogEntry('3070b', 1, 1, 1, 'tile1x1', 'flat', false),
    createCatalogEntry('3069b', 2, 1, 1, 'tile2x1', 'flat', false),
    createCatalogEntry('3068b', 2, 2, 1, 'tile2x2', 'flat', false),
    createCatalogEntry('3031', 4, 4, 1, 'plate4x4', 'flat'),
    createCatalogEntry('3035', 8, 4, 1, 'plate8x4', 'flat'),
    createCatalogEntry('4073', 1, 1, 1, 'plate1x1round', 'round'),
    createCatalogEntry('4282', 16, 2, 1, 'plate16x2', 'flat', true, 0),
    createCatalogEntry('80319', 8, 8, 1, 'plate8x8', 'baseplate', true, 0)
]

const CATALOG_BY_ID = new Map<string, PartCatalogEntry>()
for (const entry of PART_CATALOG_LIST) {
    CATALOG_BY_ID.set(entry.id.toLowerCase(), entry)
}

export function normalizePartId(name: string): string {
    const trimmed = name.trim().replace(/\\/g, '/')
    const lastSlash = trimmed.lastIndexOf('/')
    const base = lastSlash >= 0 ? trimmed.slice(lastSlash + 1) : trimmed
    const lower = base.toLowerCase()
    return lower.endsWith('.dat') ? lower.slice(0, -4) : lower
}

export function lookupPartCatalog(name: string): PartCatalogEntry | undefined {
    return CATALOG_BY_ID.get(normalizePartId(name))
}

export function orientationToRowMajorMatrix3(orientation: number[]): Matrix3RowMajor {
    if (!orientation || orientation.length < 11) {
        return [1, 0, 0, 0, 1, 0, 0, 0, 1]
    }
    return [
        orientation[0] ?? 1, orientation[1] ?? 0, orientation[2] ?? 0,
        orientation[4] ?? 0, orientation[5] ?? 1, orientation[6] ?? 0,
        orientation[8] ?? 0, orientation[9] ?? 0, orientation[10] ?? 1
    ]
}

export function determinant3(m: Matrix3RowMajor): number {
    return (
        m[0] * (m[4] * m[8] - m[5] * m[7])
        - m[1] * (m[3] * m[8] - m[5] * m[6])
        + m[2] * (m[3] * m[7] - m[4] * m[6])
    )
}

/**
 * Converts LDraw row-major 3x3 orientation R_L (X right, Y down, Z back)
 * into FEM row-major 3x3 orientation R_F (X right, Y back, Z up):
 *   A = [[1, 0, 0], [0, 0, 1], [0, -1, 0]] (det = +1)
 *   R_F = A * R_L * A^T
 */
export function ldrawOrientationToFemMatrix3(rL: Matrix3RowMajor): Matrix3RowMajor {
    return [
        rL[0], rL[2], -rL[1],
        rL[6], rL[8], -rL[7],
        -rL[3], -rL[5], rL[4]
    ]
}

export function ldrawPointToFemMm(pointLdu: FemVec3): FemVec3 {
    return {
        x: pointLdu.x * LEN_LDU,
        y: pointLdu.z * LEN_LDU,
        z: -pointLdu.y * LEN_LDU
    }
}

export function femPointToLdrawLdu(pointMm: FemVec3): FemVec3 {
    return {
        x: pointMm.x / LEN_LDU,
        y: -pointMm.z / LEN_LDU,
        z: pointMm.y / LEN_LDU
    }
}

export function rotateVec3(m: Matrix3RowMajor, x: number, y: number, z: number): FemVec3 {
    return {
        x: m[0] * x + m[1] * y + m[2] * z,
        y: m[3] * x + m[4] * y + m[5] * z,
        z: m[6] * x + m[7] * y + m[8] * z
    }
}

export function resolvePartSpec(part: FemPartInput): ResolvedPartSpec {
    const normalizedId = normalizePartId(part.name)
    const datName = normalizedId ? `${normalizedId}.dat` : part.name
    const catalog = lookupPartCatalog(part.name)

    const rL = orientationToRowMajorMatrix3(part.orientation)
    const femRotation = ldrawOrientationToFemMatrix3(rL)
    const det = determinant3(femRotation)
    const detSign: 1 | -1 = det < 0 ? -1 : 1

    let dimx = 1
    let dimy = 1
    let dimz = 3
    let lxMm = SEG_LEN_X_MM
    let lyMm = SEG_LEN_Y_MM
    let lzMm = 3 * SEG_LEN_Z_MM
    let localCenterXMm = 0
    let localCenterYMm = 0
    let localTopZMm = 0
    let hasTopStuds = true
    let catalogMatched = false

    if (part.dimensions) {
        dimx = Math.max(1, Math.round(part.dimensions.dimx))
        dimy = Math.max(1, Math.round(part.dimensions.dimy))
        dimz = Math.max(1, Math.round(part.dimensions.dimz))
        lxMm = dimx * SEG_LEN_X_MM
        lyMm = dimy * SEG_LEN_Y_MM
        lzMm = dimz * SEG_LEN_Z_MM
        hasTopStuds = part.dimensions.hasTopStuds ?? (catalog ? catalog.hasTopStuds : true)
        catalogMatched = Boolean(catalog)
    } else if (catalog) {
        dimx = catalog.dimx
        dimy = catalog.dimy
        dimz = catalog.dimz
        lxMm = dimx * SEG_LEN_X_MM
        lyMm = dimy * SEG_LEN_Y_MM
        lzMm = dimz * SEG_LEN_Z_MM
        hasTopStuds = catalog.hasTopStuds
        catalogMatched = true
    } else if (part.bboxLdu) {
        const min = part.bboxLdu.min
        const max = part.bboxLdu.max
        const spanX = Math.max(LEN_LDU, Math.abs(max.x - min.x))
        const spanZ = Math.max(LEN_LDU, Math.abs(max.z - min.z))
        const bodyMinY = min.y >= -4.5 && min.y <= -3.5 && max.y >= 7.5 ? 0 : min.y
        const spanY = Math.max(LEN_LDU, Math.abs(max.y - bodyMinY))

        dimx = Math.max(1, Math.round(spanX / NUM_LDU_X))
        dimy = Math.max(1, Math.round(spanZ / NUM_LDU_Y))
        dimz = Math.max(1, Math.round(spanY / NUM_LDU_Z))

        lxMm = spanX * LEN_LDU
        lyMm = spanZ * LEN_LDU
        lzMm = spanY * LEN_LDU

        localCenterXMm = 0.5 * (min.x + max.x) * LEN_LDU
        localCenterYMm = 0.5 * (min.z + max.z) * LEN_LDU
        localTopZMm = -bodyMinY * LEN_LDU
    }

    return {
        partId: part.id,
        datName,
        dimx,
        dimy,
        dimz,
        lxMm,
        lyMm,
        lzMm,
        localCenterXMm,
        localCenterYMm,
        localTopZMm,
        hasTopStuds,
        catalogMatched,
        femRotation,
        femOriginMm: ldrawPointToFemMm(part.position),
        detSign
    }
}
