import { BufferGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshPhongMaterial, Object3D } from 'three'

import { getInitialResolvedTheme, ResolvedTheme } from '../contexts/Theme'

export const STEP_EDGE_ROLE = 'step'
export const MESH_FACE_ROLE = 'mesh-face'
export const MESH_EDGE_ROLE = 'mesh-edge'

const STEP_EDGE_COLORS: Record<ResolvedTheme, number> = {
    light: 0x0f172a,
    dark: 0x64748b
}

const MESH_LOADER_PALETTE: Record<ResolvedTheme, { face: number; edge: number }> = {
    light: { face: 0xea580c, edge: 0xfef08a },
    dark: { face: 0xfb923c, edge: 0xfde047 }
}

export function getStepEdgeColor(theme: ResolvedTheme = getInitialResolvedTheme()): number {
    return STEP_EDGE_COLORS[theme]
}

export function getMeshLoaderPalette(theme: ResolvedTheme = getInitialResolvedTheme()): { face: number; edge: number } {
    return MESH_LOADER_PALETTE[theme]
}

export function buildThemedMeshGroup(faceGeometry: BufferGeometry, theme: ResolvedTheme = getInitialResolvedTheme()): Group {
    const palette = getMeshLoaderPalette(theme)

    const faceMaterial = new MeshPhongMaterial({ color: palette.face })
    const edgeGeometry = new EdgesGeometry(faceGeometry.clone(), 45)
    const edgeMaterial = new LineBasicMaterial({ color: palette.edge })

    const faceMesh = new Mesh(faceGeometry, faceMaterial)
    faceMesh.userData['themeMeshRole'] = MESH_FACE_ROLE

    const edgeMesh = new LineSegments(edgeGeometry, edgeMaterial)
    edgeMesh.userData['themeMeshRole'] = MESH_EDGE_ROLE

    const group = new Group()
    group.add(edgeMesh)
    group.add(faceMesh)

    return group
}

export function syncStepEdgesTheme(
    root: Object3D | null | undefined,
    theme: ResolvedTheme = getInitialResolvedTheme()
): void {
    if (!root) {
        return
    }
    const edgeColor = getStepEdgeColor(theme)
    root.traverse(node => {
        if (node instanceof LineSegments && node.userData?.['themeEdgeRole'] === STEP_EDGE_ROLE) {
            if (node.material instanceof LineBasicMaterial) {
                node.material.color.setHex(edgeColor)
                node.material.needsUpdate = true
            }
        }
    })
}

export function syncLoaderTheme(
    root: Object3D | null | undefined,
    theme: ResolvedTheme = getInitialResolvedTheme()
): void {
    if (!root) {
        return
    }
    const stepEdgeColor = getStepEdgeColor(theme)
    const meshPalette = getMeshLoaderPalette(theme)

    root.traverse(node => {
        if (node instanceof LineSegments && node.userData?.['themeEdgeRole'] === STEP_EDGE_ROLE) {
            if (node.material instanceof LineBasicMaterial) {
                node.material.color.setHex(stepEdgeColor)
                node.material.needsUpdate = true
            }
        } else if (node instanceof Mesh && node.userData?.['themeMeshRole'] === MESH_FACE_ROLE) {
            if (node.material instanceof MeshPhongMaterial) {
                node.material.color.setHex(meshPalette.face)
                node.material.needsUpdate = true
            }
        } else if (node instanceof LineSegments && node.userData?.['themeMeshRole'] === MESH_EDGE_ROLE) {
            if (node.material instanceof LineBasicMaterial) {
                node.material.color.setHex(meshPalette.edge)
                node.material.needsUpdate = true
            }
        }
    })
}
