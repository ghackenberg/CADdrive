import * as React from 'react'

import { Group, Material } from 'three'

import { VersionClient } from 'productboard-client'
import { VersionRead } from 'productboard-common'
import {
    canonicalizeUvrId,
    createFpvDroneUvrDocument,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    CustomLDrawSubmodel,
    deriveUvrVariant,
    parseCustomLDrawModel,
    parseUvrModel,
    upsertUvrConfiguration,
    UvrConfiguration,
    UvrFeatureNode,
    UvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import { useVersions } from './list'
import { computeNextSemVer, SemVer, SemVerBump } from './useEditorOperations'
import { isLDrawVersionType, loadVersionAsCustomLDrawDocument } from './useProductUvrSummaries'
import { collectUvrSubmodelPaths } from '../components/uvr/UvrEditorPanel'
import { UserContext } from '../contexts/User'
import { VersionContext } from '../contexts/Version'
import { disposeReplayGroup } from '../functions/editor'
import {
    getPlainPartLabel,
    humanizeUvrIdentifier,
    humanizeUvrViolation,
    PlainConstraintMessage
} from '../functions/plainLabels'
import { renderCleanPreviewBlob } from '../functions/render'
import { getMaterials, LDRAW_LOADER, loadMaterials } from '../loaders/ldraw'

export type ViewportDisplayMode = '100' | '150-ghost' | '150-all'
export type SaveModalMode = 'derive-100' | 'save-preset'

const IDENTITY_ORIENTATION = [1, 0, 0, 0, 1, 0, 0, 0, 1]

export function sameFeatureSet(a: string[], b: string[]): boolean {
    const setA = new Set(a.map(id => canonicalizeUvrId(id)))
    const setB = new Set(b.map(id => canonicalizeUvrId(id)))
    if (setA.size !== setB.size) {
        return false
    }
    return Array.from(setA).every(id => setB.has(id))
}

export function defaultFeatureSelection(uvr: UvrModel): string[] {
    if (uvr.configurations.length > 0) {
        const validConfig = uvr.configurations.find(cfg => validateUvrSelection(uvr, cfg.id).valid)
        const initial = validConfig || uvr.configurations[0]
        return initial ? [...initial.requiredFeatures] : []
    }
    const chosen: string[] = []
    for (const node of Object.values(uvr.features)) {
        if (node.nature === 'abstract' && (node.groupLogic === 'xor' || node.groupLogic === 'or') && node.childFeatureIds.length > 0) {
            if (node.presence === 'mandatory') {
                const firstChild = node.childFeatureIds[0]
                if (firstChild) {
                    chosen.push(firstChild)
                }
            }
        }
    }
    return chosen
}

export function wrapDocumentAsVariantKit(doc: CustomLDrawDocument | null): CustomLDrawDocument {
    const baseDoc = doc || { version: 2 as const, rootName: 'model.ldr', parts: [], submodels: [] }
    const leafParts = baseDoc.parts.length > 0
        ? baseDoc.parts
        : baseDoc.submodels.flatMap(sub => sub.parts)

    const splitIdx = Math.max(1, Math.ceil(leafParts.length * 0.65))
    const coreParts: CustomLDrawModelPart[] = leafParts.slice(0, splitIdx)
    const addonParts: CustomLDrawModelPart[] = leafParts.slice(splitIdx)

    const refPart = (id: string, subName: string): CustomLDrawModelPart => ({
        id,
        name: subName,
        color: '16',
        position: { x: 0, y: 0, z: 0 },
        orientation: [...IDENTITY_ORIENTATION],
        submodel: subName
    })

    const submodels: CustomLDrawSubmodel[] = [
        { name: 'ct_full_build (ft_mc_core_build + ft_oc_top_details).ldr', parts: [] },
        { name: 'ct_core_frame (ft_mc_core_build).ldr', parts: [] },
        { name: 'ft_mc_core_build.ldr', parts: [refPart('ref-pt-core', 'pt_core_build.ldr')] },
        { name: 'pt_core_build.ldr', parts: coreParts.length > 0 ? coreParts : [] }
    ]

    const rootParts: CustomLDrawModelPart[] = [
        refPart('ct-full', 'ct_full_build (ft_mc_core_build + ft_oc_top_details).ldr'),
        refPart('ct-core', 'ct_core_frame (ft_mc_core_build).ldr'),
        refPart('ft-core', 'ft_mc_core_build.ldr')
    ]

    if (addonParts.length > 0) {
        submodels.push(
            { name: 'ft_oc_top_details.ldr', parts: [refPart('ref-pt-addon', 'pt_top_details.ldr')] },
            { name: 'pt_top_details.ldr', parts: addonParts }
        )
        rootParts.push(refPart('ft-addon', 'ft_oc_top_details.ldr'))
    } else {
        submodels.splice(0, 2, { name: 'ct_standard_build (ft_mc_core_build).ldr', parts: [] })
        rootParts[0] = refPart('ct-standard', 'ct_standard_build (ft_mc_core_build).ldr')
        rootParts.splice(1, 1)
    }

    return {
        version: 2,
        rootName: baseDoc.rootName || 'variant-kit.ldr',
        parts: rootParts,
        submodels
    }
}

export interface UseVariantStudioOptions {
    productId: string
    version: VersionRead | undefined
    requestedPreset?: string
    enableCompare?: boolean
    onSaved?: (savedVersion: VersionRead, mode: SaveModalMode) => void | Promise<void>
}

export interface UseVariantStudioResult {
    viewRef: React.RefObject<import('../components/widgets/ModelView3D').ModelView3D>
    previewGroupRef: React.MutableRefObject<Group>
    compareGroupRef: React.MutableRefObject<Group>
    availableMaterials: Material[] | undefined
    sourceDoc: CustomLDrawDocument | null
    uvrModel: UvrModel | null
    isLoading: boolean
    loadError: string | undefined
    starterNote: string | undefined
    selectedFeatureIds: string[]
    setSelectedFeatureIds: React.Dispatch<React.SetStateAction<string[]>>
    displayMode: ViewportDisplayMode
    setDisplayMode: React.Dispatch<React.SetStateAction<ViewportDisplayMode>>
    highlightConflicts: boolean
    setHighlightConflicts: React.Dispatch<React.SetStateAction<boolean>>
    sceneVersion: number
    validation: ReturnType<typeof validateUvrSelection> | null
    derivation: ReturnType<typeof deriveUvrVariant> | null
    activePreset: UvrConfiguration | undefined
    presetValidityMap: Map<string, boolean>
    featureById: Map<string, UvrFeatureNode>
    conflictFeatureIdSet: Set<string>
    highlightedPaths: string[]
    markedPaths: string[]
    humanizedViolations: Array<{ raw: ReturnType<typeof validateUvrSelection>['violations'][number]; plain: PlainConstraintMessage }>
    xorGroups: UvrFeatureNode[]
    orGroups: UvrFeatureNode[]
    standaloneFeatures: UvrFeatureNode[]
    totalLeafParts: number
    currentDisplayLabel: string
    compareActive: boolean
    setCompareActive: React.Dispatch<React.SetStateAction<boolean>>
    comparePreset: UvrConfiguration | undefined
    setComparePresetId: React.Dispatch<React.SetStateAction<string>>
    compareSplitRatio: number
    setCompareSplitRatio: React.Dispatch<React.SetStateAction<number>>
    compareReadyVersion: number
    compareBomDelta: string[] | null
    saveMode: SaveModalMode
    saveOpen: boolean
    setSaveOpen: React.Dispatch<React.SetStateAction<boolean>>
    presetName: string
    setPresetName: React.Dispatch<React.SetStateAction<string>>
    description: string
    setDescription: React.Dispatch<React.SetStateAction<string>>
    bump: SemVerBump
    setBump: React.Dispatch<React.SetStateAction<SemVerBump>>
    nextSemVer: SemVer
    isSaving: boolean
    saveError: string | undefined
    saveSuccessMessage: string | undefined
    setSaveSuccessMessage: React.Dispatch<React.SetStateAction<string | undefined>>
    selectXorOption: (group: UvrFeatureNode, chosenChildId: string) => void
    toggleMultiFeature: (featureId: string) => void
    applyConstraintAutoFix: (fix: PlainConstraintMessage) => void
    handleLoadFpvDemo: () => void
    handleWrapCurrentModel: () => void
    openSaveModal: (mode: SaveModalMode) => void
    handleConfirmSave: () => Promise<void>
}

export function useVariantStudio({
    productId,
    version,
    requestedPreset = '',
    enableCompare = false,
    onSaved
}: UseVariantStudioOptions): UseVariantStudioResult {
    const versions = useVersions(productId)
    const { contextUser } = React.useContext(UserContext)
    const { setContextVersion } = React.useContext(VersionContext)

    const viewRef = React.useRef<import('../components/widgets/ModelView3D').ModelView3D>(null)
    const previewGroupRef = React.useRef<Group>(new Group())
    const compareGroupRef = React.useRef<Group>(new Group())
    const availableMaterialsRef = React.useRef<Material[] | undefined>(undefined)
    const hasInitializedCameraRef = React.useRef<boolean>(false)
    const buildTokenRef = React.useRef<number>(0)
    const compareTokenRef = React.useRef<number>(0)

    const [availableMaterials, setAvailableMaterials] = React.useState<Material[]>()
    const [sourceDoc, setSourceDoc] = React.useState<CustomLDrawDocument | null>(null)
    const [uvrModel, setUvrModel] = React.useState<UvrModel | null>(null)
    const [isLoading, setIsLoading] = React.useState<boolean>(true)
    const [loadError, setLoadError] = React.useState<string>()
    const [starterNote, setStarterNote] = React.useState<string>()

    const [selectedFeatureIds, setSelectedFeatureIds] = React.useState<string[]>([])
    const [displayMode, setDisplayMode] = React.useState<ViewportDisplayMode>('100')
    const [highlightConflicts, setHighlightConflicts] = React.useState<boolean>(true)
    const [sceneVersion, setSceneVersion] = React.useState<number>(0)

    const [compareActive, setCompareActive] = React.useState<boolean>(false)
    const [comparePresetId, setComparePresetId] = React.useState<string>('')
    const [compareSplitRatio, setCompareSplitRatio] = React.useState<number>(0.5)
    const [compareReadyVersion, setCompareReadyVersion] = React.useState<number>(0)

    const [saveMode, setSaveMode] = React.useState<SaveModalMode>('derive-100')
    const [saveOpen, setSaveOpen] = React.useState<boolean>(false)
    const [presetName, setPresetName] = React.useState<string>('')
    const [description, setDescription] = React.useState<string>('')
    const [bump, setBump] = React.useState<SemVerBump>('minor')
    const [isSaving, setIsSaving] = React.useState<boolean>(false)
    const [saveError, setSaveError] = React.useState<string>()
    const [saveSuccessMessage, setSaveSuccessMessage] = React.useState<string>()

    availableMaterialsRef.current = availableMaterials

    React.useEffect(() => {
        let active = true
        getMaterials().then(mats => {
            if (active) {
                setAvailableMaterials(mats)
            }
        }).catch(() => {
            // handled via loader fallback
        })
        return () => {
            active = false
        }
    }, [])

    React.useEffect(() => {
        const preview = previewGroupRef.current
        const compare = compareGroupRef.current
        return () => {
            disposeReplayGroup(preview, availableMaterialsRef.current || [])
            disposeReplayGroup(compare, availableMaterialsRef.current || [])
        }
    }, [])

    React.useEffect(() => {
        if (!version) {
            return undefined
        }
        if (!isLDrawVersionType(version.modelType)) {
            setIsLoading(false)
            setLoadError(`File type "${version.modelType}" cannot be mixed with brick variants yet.`)
            return undefined
        }

        let cancelled = false
        setIsLoading(true)
        setLoadError(undefined)
        setStarterNote(undefined)
        setSaveOpen(false)
        setSaveError(undefined)
        setSaveSuccessMessage(undefined)
        hasInitializedCameraRef.current = false

        ;(async () => {
            try {
                const doc = await loadVersionAsCustomLDrawDocument(version)
                if (cancelled || !doc) {
                    return
                }
                const parsed = parseUvrModel(doc)
                setSourceDoc(doc)
                setUvrModel(parsed)
                if (requestedPreset && parsed.configurations.length > 0) {
                    const wanted = canonicalizeUvrId(requestedPreset)
                    const matched = parsed.configurations.find(cfg => (
                        canonicalizeUvrId(cfg.name) === wanted
                        || canonicalizeUvrId(cfg.id) === wanted
                    ))
                    setSelectedFeatureIds(matched ? [...matched.requiredFeatures] : defaultFeatureSelection(parsed))
                } else {
                    setSelectedFeatureIds(defaultFeatureSelection(parsed))
                }
                setIsLoading(false)
            } catch (err) {
                if (!cancelled) {
                    setLoadError(err instanceof Error ? err.message : 'Failed to load model for variant configuration.')
                    setIsLoading(false)
                }
            }
        })()

        return () => {
            cancelled = true
        }
    }, [version, requestedPreset])

    const featureById = React.useMemo(() => {
        const map = new Map<string, UvrFeatureNode>()
        if (!uvrModel) {
            return map
        }
        for (const node of Object.values(uvrModel.features)) {
            map.set(node.id, node)
            map.set(node.id.toLowerCase(), node)
        }
        return map
    }, [uvrModel])

    const presetValidityMap = React.useMemo(() => {
        const map = new Map<string, boolean>()
        if (!uvrModel) {
            return map
        }
        for (const cfg of uvrModel.configurations) {
            map.set(cfg.id, validateUvrSelection(uvrModel, cfg.id).valid)
        }
        return map
    }, [uvrModel])

    const validation = React.useMemo(() => {
        if (!uvrModel) {
            return null
        }
        return validateUvrSelection(uvrModel, selectedFeatureIds)
    }, [uvrModel, selectedFeatureIds])

    const derivation = React.useMemo(() => {
        if (!uvrModel) {
            return null
        }
        return deriveUvrVariant(uvrModel, selectedFeatureIds, { allowInvalid: true })
    }, [uvrModel, selectedFeatureIds])

    const activePreset: UvrConfiguration | undefined = React.useMemo(() => {
        if (!uvrModel) {
            return undefined
        }
        return uvrModel.configurations.find(cfg => sameFeatureSet(cfg.requiredFeatures, selectedFeatureIds))
    }, [uvrModel, selectedFeatureIds])

    const comparePreset: UvrConfiguration | undefined = React.useMemo(() => {
        if (!enableCompare || !uvrModel || uvrModel.configurations.length === 0) {
            return undefined
        }
        if (comparePresetId) {
            const found = uvrModel.configurations.find(cfg => cfg.id === comparePresetId)
            if (found) {
                return found
            }
        }
        return uvrModel.configurations.find(cfg => cfg.id !== activePreset?.id) || uvrModel.configurations[0]
    }, [enableCompare, uvrModel, comparePresetId, activePreset])

    const compareBomDelta = React.useMemo(() => {
        if (!enableCompare || !compareActive || !uvrModel || !validation || !comparePreset) {
            return null
        }
        const compareValidation = validateUvrSelection(uvrModel, comparePreset.id)
        const countMap = (bom: typeof validation.bom) => {
            const m = new Map<string, number>()
            for (const item of bom) {
                const label = getPlainPartLabel(item.moduleId) || humanizeUvrIdentifier(item.label)
                m.set(label, (m.get(label) || 0) + item.instances)
            }
            return m
        }
        const mapA = countMap(validation.bom)
        const mapB = countMap(compareValidation.bom)
        const keys = Array.from(new Set([...mapA.keys(), ...mapB.keys()]))
        const diffs: string[] = []
        for (const k of keys) {
            const a = mapA.get(k) || 0
            const b = mapB.get(k) || 0
            if (b !== a) {
                diffs.push(`${b > a ? '+' : ''}${b - a} ${k}`)
            }
        }
        return diffs.slice(0, 5)
    }, [enableCompare, compareActive, uvrModel, validation, comparePreset])

    React.useEffect(() => {
        if (!uvrModel) {
            return
        }
        const docToRender = !uvrModel.isUvrModel
            ? (sourceDoc || uvrModel.document)
            : (displayMode === '100' && derivation ? derivation.derivedDocument : uvrModel.document)

        const token = ++buildTokenRef.current
        ;(async () => {
            try {
                const built = await parseCustomLDrawModel(
                    LDRAW_LOADER,
                    loadMaterials(),
                    JSON.stringify(docToRender)
                )
                const sharedMaterials = availableMaterialsRef.current || []
                if (buildTokenRef.current !== token) {
                    disposeReplayGroup(built, sharedMaterials)
                    return
                }

                const container = previewGroupRef.current
                for (const oldChild of [...container.children]) {
                    container.remove(oldChild)
                    disposeReplayGroup(oldChild, sharedMaterials)
                }
                container.rotation.x = Math.PI
                for (const child of [...built.children]) {
                    container.add(child)
                }
                disposeReplayGroup(built, sharedMaterials)

                setSceneVersion(prev => prev + 1)
                if (!hasInitializedCameraRef.current) {
                    hasInitializedCameraRef.current = true
                    viewRef.current?.resetCamera()
                }
            } catch (err) {
                if (buildTokenRef.current === token) {
                    setLoadError(err instanceof Error ? err.message : 'Failed to render 3D variant preview.')
                }
            }
        })()
    }, [uvrModel, sourceDoc, derivation, displayMode])

    React.useEffect(() => {
        if (!enableCompare || !compareActive || !uvrModel || !uvrModel.isUvrModel || !comparePreset) {
            const container = compareGroupRef.current
            if (container.children.length > 0) {
                const sharedMaterials = availableMaterialsRef.current || []
                for (const oldChild of [...container.children]) {
                    container.remove(oldChild)
                    disposeReplayGroup(oldChild, sharedMaterials)
                }
                setCompareReadyVersion(prev => prev + 1)
            }
            return
        }

        const compareDerivation = deriveUvrVariant(uvrModel, comparePreset.id, { allowInvalid: true })
        const token = ++compareTokenRef.current
        ;(async () => {
            try {
                const built = await parseCustomLDrawModel(
                    LDRAW_LOADER,
                    loadMaterials(),
                    JSON.stringify(compareDerivation.derivedDocument)
                )
                const sharedMaterials = availableMaterialsRef.current || []
                if (compareTokenRef.current !== token) {
                    disposeReplayGroup(built, sharedMaterials)
                    return
                }
                const container = compareGroupRef.current
                for (const oldChild of [...container.children]) {
                    container.remove(oldChild)
                    disposeReplayGroup(oldChild, sharedMaterials)
                }
                container.rotation.x = Math.PI
                for (const child of [...built.children]) {
                    container.add(child)
                }
                disposeReplayGroup(built, sharedMaterials)
                setCompareReadyVersion(prev => prev + 1)
            } catch {
                // ignore transient compare errors
            }
        })()
    }, [enableCompare, compareActive, uvrModel, comparePreset])

    const conflictFeatureIdSet = React.useMemo(() => {
        const ids = new Set<string>()
        if (!validation || validation.valid) {
            return ids
        }
        for (const violation of validation.violations) {
            for (const id of violation.conflictingFeatureIds) {
                ids.add(id)
            }
            if (violation.sourceFeatureId && violation.sourceFeatureId.startsWith('ft_c_')) {
                ids.add(violation.sourceFeatureId)
            }
        }
        return ids
    }, [validation])

    const { highlightedPaths, markedPaths } = React.useMemo(() => {
        if (!validation) {
            return { highlightedPaths: [] as string[], markedPaths: [] as string[] }
        }
        const highlighted = highlightConflicts && conflictFeatureIdSet.size > 0
            ? collectUvrSubmodelPaths(previewGroupRef.current, Array.from(conflictFeatureIdSet))
            : []

        const marked = displayMode === '150-ghost'
            ? collectUvrSubmodelPaths(previewGroupRef.current, validation.activeFeatureIds.filter(id => !conflictFeatureIdSet.has(id)))
            : []

        return { highlightedPaths: highlighted, markedPaths: marked }
    }, [validation, highlightConflicts, conflictFeatureIdSet, displayMode, sceneVersion])

    const humanizedViolations = React.useMemo(() => {
        if (!validation || validation.valid) {
            return []
        }
        return validation.violations.map(v => ({
            raw: v,
            plain: humanizeUvrViolation(v, featureById)
        }))
    }, [validation, featureById])

    const nextSemVer = React.useMemo(
        () => computeNextSemVer(versions, version, bump),
        [versions, version, bump]
    )

    const selectXorOption = React.useCallback((group: UvrFeatureNode, chosenChildId: string) => {
        setSaveSuccessMessage(undefined)
        setSelectedFeatureIds(prev => {
            const siblings = new Set(group.childFeatureIds)
            const filtered = prev.filter(id => !siblings.has(id))
            return [...filtered, chosenChildId]
        })
    }, [])

    const toggleMultiFeature = React.useCallback((featureId: string) => {
        setSaveSuccessMessage(undefined)
        setSelectedFeatureIds(prev => (
            prev.includes(featureId)
                ? prev.filter(id => id !== featureId)
                : [...prev, featureId]
        ))
    }, [])

    const applyConstraintAutoFix = React.useCallback((fix: PlainConstraintMessage) => {
        if (!uvrModel) {
            return
        }
        setSaveSuccessMessage(undefined)
        const xorGroupsAll = Object.values(uvrModel.features).filter(
            f => f.nature === 'abstract' && f.groupLogic === 'xor'
        )
        setSelectedFeatureIds(prev => {
            const toRemove = new Set(fix.deselectFeatureIds || [])
            const toAdd = fix.selectFeatureIds || []
            for (const addId of toAdd) {
                const parentXor = xorGroupsAll.find(g => g.childFeatureIds.includes(addId))
                if (parentXor) {
                    for (const siblingId of parentXor.childFeatureIds) {
                        if (siblingId !== addId) {
                            toRemove.add(siblingId)
                        }
                    }
                }
            }
            const next = prev.filter(id => !toRemove.has(id))
            for (const addId of toAdd) {
                if (!next.includes(addId)) {
                    next.push(addId)
                }
            }
            return next
        })
    }, [uvrModel])

    const handleLoadFpvDemo = React.useCallback(() => {
        const demoDoc = createFpvDroneUvrDocument()
        const parsed = parseUvrModel(demoDoc)
        hasInitializedCameraRef.current = false
        setLoadError(undefined)
        setStarterNote('Loaded FPV Drone Sample Kit — customize options, test rules, or save a design.')
        setSourceDoc(demoDoc)
        setUvrModel(parsed)
        setSelectedFeatureIds(defaultFeatureSelection(parsed))
        setDisplayMode('150-ghost')
    }, [])

    const handleWrapCurrentModel = React.useCallback(() => {
        const wrapped = wrapDocumentAsVariantKit(sourceDoc)
        const parsed = parseUvrModel(wrapped)
        hasInitializedCameraRef.current = false
        setLoadError(undefined)
        setStarterNote('Wrapped current model as a modular Variant Kit — toggle parts or save a ready-made design.')
        setSourceDoc(wrapped)
        setUvrModel(parsed)
        setSelectedFeatureIds(defaultFeatureSelection(parsed))
        setDisplayMode('100')
    }, [sourceDoc])

    const openSaveModal = React.useCallback((mode: SaveModalMode) => {
        if (!validation?.valid) {
            return
        }
        setSaveMode(mode)
        setSaveError(undefined)
        setSaveSuccessMessage(undefined)
        if (mode === 'derive-100') {
            const label = activePreset ? humanizeUvrIdentifier(activePreset.name) : 'Custom Design'
            setDescription(`Ready design: ${label}`)
            setBump('minor')
        } else {
            const suggested = presetName.trim() || 'custom_design'
            setPresetName(suggested)
            setDescription(`Added Ready-Made Design: ${humanizeUvrIdentifier(suggested)}`)
            setBump('patch')
        }
        setSaveOpen(true)
    }, [validation, activePreset, presetName])

    const handleConfirmSave = React.useCallback(async () => {
        if (!version || !uvrModel || !sourceDoc || !derivation || !validation?.valid) {
            return
        }
        if (!contextUser) {
            setSaveError('Please sign in to save a model.')
            return
        }
        setIsSaving(true)
        setSaveError(undefined)
        try {
            const cleanPresetKey = presetName.trim() || 'custom_design'
            const docToSave = saveMode === 'derive-100'
                ? derivation.derivedDocument
                : upsertUvrConfiguration(sourceDoc, cleanPresetKey, selectedFeatureIds)

            const { major, minor, patch } = computeNextSemVer(versions, version, bump)
            const modelJson = JSON.stringify(docToSave)
            const modelBlob = new Blob([modelJson], { type: 'application/x-ldraw-model' })
            const deltaBlob = new Blob([JSON.stringify([])], { type: 'application/x-ldraw-delta' })
            let imageBlob: Blob | null = null
            try {
                const previewGroup = await parseCustomLDrawModel(LDRAW_LOADER, loadMaterials(), modelJson)
                try {
                    imageBlob = await renderCleanPreviewBlob(previewGroup)
                } finally {
                    disposeReplayGroup(previewGroup, availableMaterialsRef.current || [])
                }
            } catch {
                imageBlob = null
            }

            const savedVersion: VersionRead = await VersionClient.addVersion(
                productId,
                {
                    baseVersionIds: [version.versionId],
                    major,
                    minor,
                    patch,
                    description: description.trim()
                },
                { model: modelBlob, delta: deltaBlob, image: imageBlob }
            )
            setContextVersion(savedVersion)

            if (saveMode === 'save-preset') {
                const updatedParsed = parseUvrModel(docToSave)
                setSourceDoc(docToSave)
                setUvrModel(updatedParsed)
                setSaveOpen(false)
                setIsSaving(false)
                setPresetName('')
                setSaveSuccessMessage(`Saved "${humanizeUvrIdentifier(cleanPresetKey)}" as a Ready-Made Design (v${major}.${minor}.${patch}).`)
                await onSaved?.(savedVersion, saveMode)
                return
            }

            setSaveOpen(false)
            setIsSaving(false)
            await onSaved?.(savedVersion, saveMode)
        } catch (err) {
            setSaveError(err instanceof Error ? err.message : 'Failed to save model.')
            setIsSaving(false)
        }
    }, [
        version,
        uvrModel,
        sourceDoc,
        derivation,
        validation,
        contextUser,
        presetName,
        saveMode,
        selectedFeatureIds,
        versions,
        bump,
        productId,
        description,
        setContextVersion,
        onSaved
    ])

    const allFeatures = uvrModel ? Object.values(uvrModel.features) : []
    const xorGroups = allFeatures.filter(f => f.nature === 'abstract' && f.groupLogic === 'xor' && f.childFeatureIds.length > 0)
    const orGroups = allFeatures.filter(f => f.nature === 'abstract' && f.groupLogic === 'or' && f.childFeatureIds.length > 0)
    const groupedChildIds = new Set<string>([
        ...xorGroups.flatMap(g => g.childFeatureIds),
        ...orGroups.flatMap(g => g.childFeatureIds)
    ])
    const standaloneFeatures = allFeatures.filter(
        f => f.nature === 'concrete' && !groupedChildIds.has(f.id)
    )
    const totalLeafParts = (validation?.bom || []).reduce((sum, entry) => sum + entry.totalLeafParts, 0)
    const currentDisplayLabel = activePreset ? humanizeUvrIdentifier(activePreset.name) : 'Custom Selection'

    return {
        viewRef,
        previewGroupRef,
        compareGroupRef,
        availableMaterials,
        sourceDoc,
        uvrModel,
        isLoading,
        loadError,
        starterNote,
        selectedFeatureIds,
        setSelectedFeatureIds,
        displayMode,
        setDisplayMode,
        highlightConflicts,
        setHighlightConflicts,
        sceneVersion,
        validation,
        derivation,
        activePreset,
        presetValidityMap,
        featureById,
        conflictFeatureIdSet,
        highlightedPaths,
        markedPaths,
        humanizedViolations,
        xorGroups,
        orGroups,
        standaloneFeatures,
        totalLeafParts,
        currentDisplayLabel,
        compareActive,
        setCompareActive,
        comparePreset,
        setComparePresetId,
        compareSplitRatio,
        setCompareSplitRatio,
        compareReadyVersion,
        compareBomDelta,
        saveMode,
        saveOpen,
        setSaveOpen,
        presetName,
        setPresetName,
        description,
        setDescription,
        bump,
        setBump,
        nextSemVer,
        isSaving,
        saveError,
        saveSuccessMessage,
        setSaveSuccessMessage,
        selectXorOption,
        toggleMultiFeature,
        applyConstraintAutoFix,
        handleLoadFpvDemo,
        handleWrapCurrentModel,
        openSaveModal,
        handleConfirmSave
    }
}
