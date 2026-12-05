import { Color, Material } from 'three'

export function getMaterialColor(material: Material): string {
    if ('color' in material && (material as Material & { color?: unknown }).color instanceof Color) {
        const color = (material as Material & { color: Color }).color
        const r = Math.round(color.r * 255)
        const g = Math.round(color.g * 255)
        const b = Math.round(color.b * 255)
        return `rgb(${r},${g},${b})`
    }
    throw 'Material type not supported!'
}
