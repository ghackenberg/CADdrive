import { Group, Object3D } from 'three'

import {
    canonicalizeUvrId,
    classifyUvrConstraintExpression,
    parseUvrSubmodelName,
    UvrFeatureNature,
    UvrFeaturePresence,
    UvrGroupLogic,
    UvrLocalConstraint
} from 'productboard-ldraw'

import { formatModelGraphNodeName } from './plainLabels'

export type ModelGraphNodeKind =
    | 'root'
    | 'design'
    | 'rule'
    | 'requires'
    | 'excludes'
    | 'choice'
    | 'choice-xor'
    | 'choice-or'
    | 'choice-mandatory'
    | 'choice-optional'
    | 'group'
    | 'submodel'
    | 'part'
    | 'line'
    | 'bone'
    | 'camera'
    | 'object'

export type NodeUvrTier = 'configuration' | 'constraint' | 'feature' | 'part' | 'other'

export interface NodeUvrTierInfo {
    tier: NodeUvrTier | null
    canonicalId: string
    rawName: string
    expression?: string
    presence?: UvrFeaturePresence
    nature?: UvrFeatureNature
    groupLogic?: UvrGroupLogic
    localConstraints?: UvrLocalConstraint[]
    displayLabel?: string
}

export function getRawNodeName(object: Object3D): string {
    const sub = object.userData?.['submodel']
    if (typeof sub === 'string' && sub.trim().length > 0) {
        return sub.trim()
    }
    return (object.name || '').trim()
}

export function isGroupNode(object: Object3D, isRoot: boolean): boolean {
    if (isRoot) {
        return true
    }
    if (object.userData?.['isSubmodel']) {
        return true
    }
    const rawName = getRawNodeName(object)
    if (!rawName) {
        return false
    }
    if (/^(?:ct|ft|pt)_/i.test(rawName) || /\.(?:ldr|mpd)$/i.test(rawName)) {
        return true
    }
    if (object instanceof Group && !rawName.toLowerCase().endsWith('.dat')) {
        return object.children.some(child => Boolean(child.name))
    }
    return false
}

export function isLeafBrickNode(object: Object3D, isRoot: boolean): boolean {
    return !isRoot && !isGroupNode(object, false) && Boolean(object.name)
}

export function isDatBrickNode(object: Object3D, isRoot: boolean): boolean {
    if (!isLeafBrickNode(object, isRoot)) {
        return false
    }
    return getRawNodeName(object).toLowerCase().endsWith('.dat')
}

export function resolveUvrTierInfo(object: Object3D, isRoot: boolean): NodeUvrTierInfo {
    const rawName = getRawNodeName(object)
    if (isRoot || !rawName || !isGroupNode(object, false)) {
        return { tier: null, canonicalId: '', rawName }
    }
    const parsed = parseUvrSubmodelName(rawName)
    if (parsed.tier === 'other') {
        return { tier: null, canonicalId: '', rawName }
    }
    const canonicalId = canonicalizeUvrId(parsed.id || rawName)
    if (parsed.tier === 'configuration') {
        return {
            tier: parsed.tier,
            canonicalId,
            rawName,
            displayLabel: formatModelGraphNodeName(rawName)
        }
    }
    if (parsed.tier === 'constraint') {
        return {
            tier: parsed.tier,
            canonicalId,
            rawName,
            expression: parsed.expression,
            displayLabel: formatModelGraphNodeName(rawName)
        }
    }
    if (parsed.tier === 'feature') {
        return {
            tier: parsed.tier,
            canonicalId,
            rawName,
            presence: parsed.presence,
            nature: parsed.nature,
            groupLogic: parsed.groupLogic,
            localConstraints: parsed.localConstraints,
            displayLabel: parsed.label
        }
    }
    return {
        tier: parsed.tier,
        canonicalId,
        rawName,
        displayLabel: parsed.label
    }
}

export function resolveModelGraphNodeKind(object: Object3D, isRoot: boolean): ModelGraphNodeKind {
    if (isRoot) {
        return 'root'
    }
    if (isGroupNode(object, false)) {
        const tierInfo = resolveUvrTierInfo(object, false)
        switch (tierInfo.tier) {
            case 'configuration':
                return 'design'
            case 'constraint': {
                const simple = tierInfo.expression
                    ? classifyUvrConstraintExpression(tierInfo.expression)
                    : null
                if (simple) {
                    return simple.type === 'REQ' ? 'requires' : 'excludes'
                }
                return 'rule'
            }
            case 'feature':
                if (tierInfo.groupLogic === 'xor') {
                    return 'choice-xor'
                }
                if (tierInfo.groupLogic === 'or') {
                    return 'choice-or'
                }
                if (tierInfo.presence === 'mandatory') {
                    return 'choice-mandatory'
                }
                if (tierInfo.presence === 'optional') {
                    return 'choice-optional'
                }
                return 'choice'
            case 'part':
                return 'group'
            default:
                return 'submodel'
        }
    }
    if (isDatBrickNode(object, false)) {
        return 'part'
    }
    switch (object.type) {
        case 'LineSegments':
        case 'Line':
        case 'LineLoop':
            return 'line'
        case 'Bone':
            return 'bone'
        case 'PerspectiveCamera':
        case 'OrthographicCamera':
        case 'Camera':
            return 'camera'
        case 'Mesh':
        case 'SkinnedMesh':
        case 'InstancedMesh':
        case 'Group':
            return 'part'
        case 'Object3D':
            return object.userData?.['id'] ? 'part' : 'object'
        default:
            return 'part'
    }
}

export interface SnapshotNodeKindInput {
    nodeKind?: ModelGraphNodeKind
    isRoot?: boolean
    isSubmodel?: boolean
    isLeafPart?: boolean
    objectType?: string
    stableId?: string
}

export function resolveSnapshotNodeKind(snapshot?: SnapshotNodeKindInput): ModelGraphNodeKind {
    if (!snapshot) {
        return 'object'
    }
    if (snapshot.nodeKind) {
        return snapshot.nodeKind
    }
    if (snapshot.isRoot) {
        return 'root'
    }
    if (snapshot.isSubmodel) {
        return 'submodel'
    }
    if (snapshot.isLeafPart) {
        return 'part'
    }
    switch (snapshot.objectType) {
        case 'LineSegments':
        case 'Line':
        case 'LineLoop':
            return 'line'
        case 'Bone':
            return 'bone'
        case 'PerspectiveCamera':
        case 'OrthographicCamera':
        case 'Camera':
            return 'camera'
        case 'Mesh':
        case 'SkinnedMesh':
        case 'InstancedMesh':
        case 'Group':
            return 'part'
        case 'Object3D':
            return snapshot.stableId ? 'part' : 'object'
        default:
            return 'object'
    }
}
