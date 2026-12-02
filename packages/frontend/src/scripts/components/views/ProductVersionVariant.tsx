import * as React from 'react'
import { useLocation, useParams } from 'react-router'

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
    exportUvrToUvl,
    parseCustomLDrawModel,
    parseUvrModel,
    upsertUvrConfiguration,
    UvrConfiguration,
    UvrFeatureNode,
    UvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import { LoadingView } from './Loading'
import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import { disposeReplayGroup } from '../../functions/editor'
import {
    getPlainPartLabel,
    humanizeGlobalConstraintExpr,
    humanizeUvrIdentifier,
    humanizeUvrPresence,
    humanizeUvrViolation,
    PlainConstraintMessage
} from '../../functions/plainLabels'
import { renderCleanPreviewBlob } from '../../functions/render'
import { useVersion } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useVersions } from '../../hooks/list'
import { computeNextSemVer, SemVerBump } from '../../hooks/useEditorOperations'
import { isLDrawVersionType, loadVersionAsCustomLDrawDocument } from '../../hooks/useProductUvrSummaries'
import { getMaterials, LDRAW_LOADER, loadMaterials } from '../../loaders/ldraw'
import { EditorSaveModal } from '../editor/EditorSaveModal'
import {
    BackIcon,
    CheckIcon,
    ChevronDownIcon,
    ChevronRightIcon,
    ConflictIcon,
    DownloadIcon,
    PlayIcon,
    ResetCameraIcon,
    SaveIcon,
    ShowIcon,
    VariantsIcon
} from '../icons/EditorIcons'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { collectUvrSubmodelPaths } from '../uvr/UvrEditorPanel'
import { ModelView3D } from '../widgets/ModelView3D'

import PartIcon from '/src/images/part.png'
import VariantIcon from '/src/images/version.png'

type ViewportDisplayMode = '100' | '150-ghost' | '150-all'
type SaveModalMode = 'derive-100' | 'save-preset'

const IDENTITY_ORIENTATION = [1, 0, 0, 0, 1, 0, 0, 0, 1]

function triggerTextDownload(filename: string, content: string, mimeType: string): void {
    const blob = new Blob([content], { type: mimeType })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
}

function sameFeatureSet(a: string[], b: string[]): boolean {
    const setA = new Set(a.map(id => canonicalizeUvrId(id)))
    const setB = new Set(b.map(id => canonicalizeUvrId(id)))
    if (setA.size !== setB.size) {
        return false
    }
    return Array.from(setA).every(id => setB.has(id))
}

function defaultFeatureSelection(uvr: UvrModel): string[] {
    if (uvr.configurations.length > 0) {
        const validConfig = uvr.configurations.find(cfg => validateUvrSelection(uvr, cfg.id).valid)
        const initial = validConfig || uvr.configurations[0]
        return [...initial.requiredFeatures]
    }
    const chosen: string[] = []
    for (const node of Object.values(uvr.features)) {
        if (node.nature === 'abstract' && (node.groupLogic === 'xor' || node.groupLogic === 'or') && node.childFeatureIds.length > 0) {
            if (node.presence === 'mandatory') {
                chosen.push(node.childFeatureIds[0])
            }
        }
    }
    return chosen
}

function wrapDocumentAsVariantKit(doc: CustomLDrawDocument | null): CustomLDrawDocument {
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

export const ProductVersionVariantView: React.FC = () => {
    const { hash, search } = useLocation()
    const { productId, versionId } = useParams<{ productId: string; versionId: string }>()
    const { goBack, push } = useAsyncHistory()

    const versions = useVersions(productId)
    const version = useVersion(productId, versionId)
    const { contextUser } = React.useContext(UserContext)
    const { setContextVersion } = React.useContext(VersionContext)

    const viewRef = React.useRef<ModelView3D>(null)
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
    const [showRules, setShowRules] = React.useState<boolean>(false)
    const [showBom, setShowBom] = React.useState<boolean>(false)
    const [sceneVersion, setSceneVersion] = React.useState<number>(0)

    // M2 A vs. B 3D Split Compare
    const [compareActive, setCompareActive] = React.useState<boolean>(false)
    const [comparePresetId, setComparePresetId] = React.useState<string>('')
    const [compareSplitRatio, setCompareSplitRatio] = React.useState<number>(0.5)
    const [compareReadyVersion, setCompareReadyVersion] = React.useState<number>(0)

    // Save Modal state (reused EditorSaveModal)
    const [saveMode, setSaveMode] = React.useState<SaveModalMode>('derive-100')
    const [saveOpen, setSaveOpen] = React.useState<boolean>(false)
    const [showPresetForm, setShowPresetForm] = React.useState<boolean>(false)
    const [presetName, setPresetName] = React.useState<string>('')
    const [description, setDescription] = React.useState<string>('')
    const [bump, setBump] = React.useState<SemVerBump>('minor')
    const [isSaving, setIsSaving] = React.useState<boolean>(false)
    const [saveError, setSaveError] = React.useState<string>()
    const [saveSuccessMessage, setSaveSuccessMessage] = React.useState<string>()

    availableMaterialsRef.current = availableMaterials
    const requestedPreset = React.useMemo(() => new URLSearchParams(search).get('preset') || '', [search])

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
        return () => {
            disposeReplayGroup(previewGroupRef.current, availableMaterialsRef.current || [])
            disposeReplayGroup(compareGroupRef.current, availableMaterialsRef.current || [])
        }
    }, [])

    // Load version document and parse Three-Tier UVR model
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
        if (!uvrModel || uvrModel.configurations.length === 0) {
            return undefined
        }
        if (comparePresetId) {
            const found = uvrModel.configurations.find(cfg => cfg.id === comparePresetId)
            if (found) {
                return found
            }
        }
        return uvrModel.configurations.find(cfg => cfg.id !== activePreset?.id) || uvrModel.configurations[0]
    }, [uvrModel, comparePresetId, activePreset])

    const compareBomDelta = React.useMemo(() => {
        if (!compareActive || !uvrModel || !validation || !comparePreset) {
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
    }, [compareActive, uvrModel, validation, comparePreset])

    // Rebuild 3D preview group cleanly whenever derivation or displayMode changes
    React.useEffect(() => {
        if (!uvrModel || !uvrModel.isUvrModel || !derivation) {
            return
        }
        const docToRender = displayMode === '100'
            ? derivation.derivedDocument
            : uvrModel.document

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
    }, [uvrModel, derivation, displayMode])

    // Rebuild compare 3D model when M2 A vs. B split compare is active
    React.useEffect(() => {
        if (!compareActive || !uvrModel || !uvrModel.isUvrModel || !comparePreset) {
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
                // ignore transient compare build errors
            }
        })()
    }, [compareActive, uvrModel, comparePreset])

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

    // Compute 3D highlight/marked paths for conflicts (RED) & Ghost Preview active parts (original colors; inactive parts translucent)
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

    const selectXorOption = (group: UvrFeatureNode, chosenChildId: string) => {
        setSaveSuccessMessage(undefined)
        setSelectedFeatureIds(prev => {
            const siblings = new Set(group.childFeatureIds)
            const filtered = prev.filter(id => !siblings.has(id))
            return [...filtered, chosenChildId]
        })
    }

    const toggleMultiFeature = (featureId: string) => {
        setSaveSuccessMessage(undefined)
        setSelectedFeatureIds(prev => (
            prev.includes(featureId)
                ? prev.filter(id => id !== featureId)
                : [...prev, featureId]
        ))
    }

    const applyConstraintAutoFix = (fix: PlainConstraintMessage) => {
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
    }

    const handleLoadFpvDemo = () => {
        const demoDoc = createFpvDroneUvrDocument()
        const parsed = parseUvrModel(demoDoc)
        hasInitializedCameraRef.current = false
        setLoadError(undefined)
        setStarterNote('Loaded FPV Drone Sample Kit — customize options, test rules, or save a design.')
        setSourceDoc(demoDoc)
        setUvrModel(parsed)
        setSelectedFeatureIds(defaultFeatureSelection(parsed))
        setDisplayMode('150-ghost')
    }

    const handleWrapCurrentBuild = () => {
        const wrapped = wrapDocumentAsVariantKit(sourceDoc)
        const parsed = parseUvrModel(wrapped)
        hasInitializedCameraRef.current = false
        setLoadError(undefined)
        setStarterNote('Wrapped current build as a modular Variant Kit — toggle parts or save a ready-made design.')
        setSourceDoc(wrapped)
        setUvrModel(parsed)
        setSelectedFeatureIds(defaultFeatureSelection(parsed))
        setDisplayMode('100')
    }

    const openSaveModal = (mode: SaveModalMode) => {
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
    }

    const handleConfirmSave = async () => {
        if (!uvrModel || !sourceDoc || !derivation || !validation?.valid) {
            return
        }
        if (!contextUser) {
            setSaveError('Please sign in to save a build.')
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
                    baseVersionIds: [versionId],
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
                return
            }

            await goBack()
        } catch (err) {
            setSaveError(err instanceof Error ? err.message : 'Failed to save build.')
            setIsSaving(false)
        }
    }

    const footerItems: ProductFooterItem[] = [
        { text: 'Variants view', image: VariantIcon, hash: '' },
        { text: '3D focus', image: PartIcon, hash: '#model' }
    ]

    if (!version || isLoading) {
        return <LoadingView/>
    }

    if (loadError || !uvrModel || !uvrModel.isUvrModel) {
        return (
            <main className='view product-version-variant variant-guard-view'>
                <div className='variant-guard-card'>
                    <VariantsIcon/>
                    <h2>Turn This Build Into Mix &amp; Match Variants</h2>
                    <p>
                        {loadError || 'This build is currently a single fixed model. Try our interactive FPV Drone sample kit right away, wrap this build into modular parts, or edit bricks in 3D.'}
                    </p>
                    <div className='variant-guard-actions'>
                        <button
                            type='button'
                            className='button fill green editor-icon-btn'
                            onClick={handleLoadFpvDemo}
                        >
                            <PlayIcon/>
                            <span>Try FPV Drone Kit</span>
                        </button>
                        {isLDrawVersionType(version.modelType) && sourceDoc && (
                            <button
                                type='button'
                                className='button fill blue editor-icon-btn'
                                onClick={handleWrapCurrentBuild}
                            >
                                <VariantsIcon/>
                                <span>Wrap Build as Variant Kit</span>
                            </button>
                        )}
                        {isLDrawVersionType(version.modelType) && (
                            <button
                                type='button'
                                className='button stroke blue editor-icon-btn'
                                onClick={() => {
                                    void push(`/products/${productId}/versions/${versionId}/editor`)
                                }}
                            >
                                <VariantsIcon/>
                                <span>Open in 3D Editor</span>
                            </button>
                        )}
                        <button
                            type='button'
                            className='button stroke gray editor-icon-btn'
                            onClick={() => {
                                void goBack()
                            }}
                        >
                            <BackIcon/>
                            <span>Back</span>
                        </button>
                    </div>
                </div>
            </main>
        )
    }

    const allFeatures = Object.values(uvrModel.features)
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

    return (
        <>
            <main className={`view sidebar persistent-split product-version-variant ${!hash ? 'hidden' : 'visible'}`}>
                <div className='variantData'>
                    <div className='variant-toolbar'>
                        <div className='variant-toolbar-group'>
                            <button
                                type='button'
                                className='button fill gray editor-icon-btn'
                                title='Back to builds'
                                aria-label='Back to builds'
                                onClick={() => {
                                    void goBack()
                                }}
                            >
                                <BackIcon/>
                            </button>
                            <span className='variant-version-pill' title={`Base build v${version.major}.${version.minor}.${version.patch}`}>
                                Variant Studio
                            </span>
                        </div>

                        <div className='variant-mode-switch' role='group' aria-label='3D preview mode'>
                            <button
                                type='button'
                                className={`variant-mode-btn ${displayMode === '100' ? 'active' : ''}`}
                                onClick={() => setDisplayMode('100')}
                            >
                                My Design
                            </button>
                            <button
                                type='button'
                                className={`variant-mode-btn ${displayMode === '150-ghost' ? 'active' : ''}`}
                                onClick={() => setDisplayMode('150-ghost')}
                            >
                                Ghost Preview
                            </button>
                            <button
                                type='button'
                                className={`variant-mode-btn ${displayMode === '150-all' ? 'active' : ''}`}
                                onClick={() => setDisplayMode('150-all')}
                            >
                                All Parts
                            </button>
                        </div>

                        <div className='variant-toolbar-actions'>
                            {uvrModel.configurations.length > 0 && (
                                <button
                                    type='button'
                                    className={`button ${compareActive ? 'fill' : 'stroke'} blue editor-icon-btn`}
                                    title='Compare your design A vs. another Ready-Made Design B'
                                    onClick={() => setCompareActive(prev => !prev)}
                                >
                                    <ShowIcon/>
                                    <span className='variant-btn-label'>Compare A⇄B</span>
                                </button>
                            )}
                            <button
                                type='button'
                                className='button stroke blue editor-icon-btn'
                                disabled={!validation?.valid}
                                title={validation?.valid ? 'Download 3D brick file (.ldr)' : 'Fix part rule conflicts before downloading'}
                                onClick={() => {
                                    if (derivation && validation?.valid) {
                                        const name = activePreset ? activePreset.name : 'custom'
                                        triggerTextDownload(`${name}_design.ldr`, derivation.ldrawText, 'text/plain')
                                    }
                                }}
                            >
                                <DownloadIcon/>
                                <span className='variant-btn-label'>Brick File</span>
                            </button>
                            <button
                                type='button'
                                className='button stroke blue editor-icon-btn'
                                title='Download variant rules (.uvl)'
                                onClick={() => {
                                    triggerTextDownload(
                                        `${(uvrModel.document.rootName || 'model').replace(/\.(ldr|mpd)$/i, '')}.uvl`,
                                        exportUvrToUvl(uvrModel),
                                        'text/plain'
                                    )
                                }}
                            >
                                <DownloadIcon/>
                                <span className='variant-btn-label'>Rules</span>
                            </button>
                            <button
                                type='button'
                                className='button fill green editor-icon-btn'
                                disabled={!validation?.valid}
                                title={validation?.valid ? 'Save My Design as a new build' : 'Fix part rule conflicts first'}
                                onClick={() => openSaveModal('derive-100')}
                            >
                                <SaveIcon/>
                                <span className='variant-btn-label'>Save Design</span>
                            </button>
                        </div>
                    </div>

                    <div className='variant-scroll'>
                        {starterNote && (
                            <div className='variant-starter-note'>
                                <span>{starterNote}</span>
                            </div>
                        )}
                        {saveSuccessMessage && (
                            <div className='variant-starter-note success' role='status'>
                                <CheckIcon/>
                                <span>{saveSuccessMessage}</span>
                            </div>
                        )}

                        {compareActive && uvrModel.configurations.length > 0 && comparePreset && (
                            <section className='variant-compare-box'>
                                <div className='variant-compare-head'>
                                    <strong>A vs. B Split Compare</strong>
                                    <select
                                        aria-label='Choose Design B to compare'
                                        value={comparePreset.id}
                                        onChange={event => setComparePresetId(event.currentTarget.value)}
                                    >
                                        {uvrModel.configurations.map(cfg => (
                                            <option key={cfg.id} value={cfg.id}>
                                                B: {humanizeUvrIdentifier(cfg.name)}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <label className='variant-compare-slider-row'>
                                    <span>A: {currentDisplayLabel} ({Math.round(compareSplitRatio * 100)}%) ⇄ B: {humanizeUvrIdentifier(comparePreset.name)}</span>
                                    <input
                                        type='range'
                                        min={5}
                                        max={95}
                                        value={Math.round(compareSplitRatio * 100)}
                                        onChange={event => setCompareSplitRatio(Number(event.currentTarget.value) / 100)}
                                    />
                                </label>
                                {compareBomDelta && (
                                    <div className='variant-compare-delta'>
                                        {compareBomDelta.length === 0 ? (
                                            <span>Identical brick kit counts.</span>
                                        ) : (
                                            compareBomDelta.map(item => (
                                                <span key={item} className='badge'>{item}</span>
                                            ))
                                        )}
                                    </div>
                                )}
                            </section>
                        )}

                        {/* Ready-Made Designs */}
                        <section className='variant-section'>
                            <div className='variant-section-title'>
                                <span>Ready-Made Designs</span>
                                {!activePreset && validation?.valid && (
                                    <button
                                        type='button'
                                        className='button stroke green variant-inline-save-btn'
                                        onClick={() => setShowPresetForm(prev => !prev)}
                                    >
                                        + Save as Ready-Made
                                    </button>
                                )}
                            </div>

                            {showPresetForm && !activePreset && validation?.valid && (
                                <form
                                    className='variant-preset-form'
                                    onSubmit={event => {
                                        event.preventDefault()
                                        if (presetName.trim()) {
                                            setShowPresetForm(false)
                                            openSaveModal('save-preset')
                                        }
                                    }}
                                >
                                    <input
                                        type='text'
                                        placeholder='Design name (e.g. Endurance)'
                                        value={presetName}
                                        required={true}
                                        onChange={event => setPresetName(event.currentTarget.value)}
                                    />
                                    <button type='submit' className='button fill green variant-inline-save-btn' disabled={!presetName.trim()}>
                                        Save Design
                                    </button>
                                    <button type='button' className='button stroke gray variant-inline-save-btn' onClick={() => setShowPresetForm(false)}>
                                        Cancel
                                    </button>
                                </form>
                            )}

                            {uvrModel.configurations.length > 0 ? (
                                <div className='variant-preset-row'>
                                    {uvrModel.configurations.map(cfg => {
                                        const isSelected = activePreset?.id === cfg.id
                                        const cfgValid = presetValidityMap.get(cfg.id) !== false
                                        return (
                                            <button
                                                key={cfg.id}
                                                type='button'
                                                className={`variant-preset-pill ${isSelected ? 'selected' : ''} ${cfgValid ? 'valid' : 'invalid'}`}
                                                onClick={() => {
                                                    setSaveSuccessMessage(undefined)
                                                    setSelectedFeatureIds([...cfg.requiredFeatures])
                                                }}
                                            >
                                                {cfgValid ? <CheckIcon/> : <ConflictIcon/>}
                                                <span>{humanizeUvrIdentifier(cfg.name)}</span>
                                            </button>
                                        )
                                    })}
                                    {!activePreset && (
                                        <span className='variant-custom-tag'>Custom mix</span>
                                    )}
                                </div>
                            ) : (
                                <p className='variant-muted-hint'>Pick parts below to create your first ready-made design.</p>
                            )}
                        </section>

                        {/* Live Self-Healing Compatibility Banner */}
                        {validation && (
                            <section className={`variant-validation-banner ${validation.valid ? 'valid' : 'invalid'}`} role='status'>
                                <div className='variant-validation-head'>
                                    <div className='variant-validation-summary'>
                                        {validation.valid ? <CheckIcon/> : <ConflictIcon/>}
                                        <strong>
                                            {validation.valid
                                                ? `All parts fit cleanly · ${validation.bom.length} kits · ${totalLeafParts} bricks`
                                                : `${validation.violations.length} Part Fit Issue${validation.violations.length === 1 ? '' : 's'}`}
                                        </strong>
                                    </div>
                                    {!validation.valid && (
                                        <label className='variant-conflict-toggle'>
                                            <input
                                                type='checkbox'
                                                checked={highlightConflicts}
                                                onChange={event => setHighlightConflicts(event.currentTarget.checked)}
                                            />
                                            <span>Show in 3D</span>
                                        </label>
                                    )}
                                </div>

                                {!validation.valid && (
                                    <ul className='variant-violation-list'>
                                        {humanizedViolations.map((entry, idx) => (
                                            <li key={`${entry.raw.kind}-${idx}`} className='variant-violation-item'>
                                                <div className='variant-violation-copy'>
                                                    <strong>{entry.plain.headline}</strong>
                                                    <span>{entry.plain.detail}</span>
                                                </div>
                                                {(entry.plain.selectFeatureIds?.length || entry.plain.deselectFeatureIds?.length) ? (
                                                    <button
                                                        type='button'
                                                        className='variant-autofix-btn'
                                                        onClick={() => applyConstraintAutoFix(entry.plain)}
                                                    >
                                                        ✨ {entry.plain.fixLabel || 'Auto-Fix'}
                                                    </button>
                                                ) : null}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </section>
                        )}

                        {/* Mix & Match Parts */}
                        <section className='variant-section'>
                            <div className='variant-section-title'>
                                <span>Mix &amp; Match Parts</span>
                                {uvrModel.globalConstraints.length > 0 && (
                                    <button
                                        type='button'
                                        className='variant-rules-toggle'
                                        onClick={() => setShowRules(prev => !prev)}
                                    >
                                        {showRules ? 'Hide' : 'Show'} {uvrModel.globalConstraints.length} compatibility rule{uvrModel.globalConstraints.length === 1 ? '' : 's'}
                                    </button>
                                )}
                            </div>

                            {showRules && uvrModel.globalConstraints.length > 0 && (
                                <div className='variant-rules-list'>
                                    {uvrModel.globalConstraints.map(rule => (
                                        <div key={rule.id} className='variant-rule-chip'>
                                            <span>{humanizeGlobalConstraintExpr(rule.expression, featureById)}</span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            <div className='variant-group-grid'>
                                {xorGroups.map(group => {
                                    const presenceInfo = humanizeUvrPresence(group.presence, group.groupLogic)
                                    return (
                                        <div key={group.id} className='variant-group-card'>
                                            <div className='variant-group-head'>
                                                <strong>{humanizeUvrIdentifier(group.label)}</strong>
                                                <span className={`variant-logic-badge ${presenceInfo.tone}`} title={presenceInfo.helper}>
                                                    {presenceInfo.badge}
                                                </span>
                                            </div>
                                            <div className='variant-option-list'>
                                                {group.childFeatureIds.map(childId => {
                                                    const child = uvrModel.features[childId]
                                                    if (!child) {
                                                        return null
                                                    }
                                                    const checked = selectedFeatureIds.includes(child.id)
                                                    const hasConflict = conflictFeatureIdSet.has(child.id)
                                                    return (
                                                        <label
                                                            key={child.id}
                                                            className={`variant-option-item ${checked ? 'checked' : ''} ${hasConflict ? 'conflict' : ''}`}
                                                        >
                                                            <input
                                                                type='radio'
                                                                name={`xor-${group.id}`}
                                                                checked={checked}
                                                                onChange={() => selectXorOption(group, child.id)}
                                                            />
                                                            <span className='variant-option-label'>{humanizeUvrIdentifier(child.label)}</span>
                                                            {child.partModuleRefs.length > 0 && (
                                                                <span className='variant-option-parts'>
                                                                    {child.partModuleRefs.map(r => `${r.count > 1 ? `${r.count}× ` : ''}${humanizeUvrIdentifier(r.moduleId)}`).join(', ')}
                                                                </span>
                                                            )}
                                                        </label>
                                                    )
                                                })}
                                            </div>
                                        </div>
                                    )
                                })}

                                {orGroups.map(group => {
                                    const presenceInfo = humanizeUvrPresence(group.presence, group.groupLogic)
                                    return (
                                        <div key={group.id} className='variant-group-card'>
                                            <div className='variant-group-head'>
                                                <strong>{humanizeUvrIdentifier(group.label)}</strong>
                                                <span className={`variant-logic-badge ${presenceInfo.tone}`} title={presenceInfo.helper}>
                                                    {presenceInfo.badge}
                                                </span>
                                            </div>
                                            <div className='variant-option-list'>
                                                {group.childFeatureIds.map(childId => {
                                                    const child = uvrModel.features[childId]
                                                    if (!child) {
                                                        return null
                                                    }
                                                    const checked = selectedFeatureIds.includes(child.id)
                                                    const hasConflict = conflictFeatureIdSet.has(child.id)
                                                    return (
                                                        <label
                                                            key={child.id}
                                                            className={`variant-option-item ${checked ? 'checked' : ''} ${hasConflict ? 'conflict' : ''}`}
                                                        >
                                                            <input
                                                                type='checkbox'
                                                                checked={checked}
                                                                onChange={() => toggleMultiFeature(child.id)}
                                                            />
                                                            <span className='variant-option-label'>{humanizeUvrIdentifier(child.label)}</span>
                                                        </label>
                                                    )
                                                })}
                                            </div>
                                        </div>
                                    )
                                })}

                                {standaloneFeatures.length > 0 && (
                                    <div className='variant-group-card'>
                                        <div className='variant-group-head'>
                                            <strong>Core &amp; Optional Parts</strong>
                                        </div>
                                        <div className='variant-option-list'>
                                            {standaloneFeatures.map(feat => {
                                                const isMandatory = feat.presence === 'mandatory'
                                                const checked = isMandatory || selectedFeatureIds.includes(feat.id)
                                                const hasConflict = conflictFeatureIdSet.has(feat.id)
                                                const presenceInfo = humanizeUvrPresence(feat.presence)
                                                return (
                                                    <label
                                                        key={feat.id}
                                                        className={`variant-option-item ${checked ? 'checked' : ''} ${isMandatory ? 'locked' : ''} ${hasConflict ? 'conflict' : ''}`}
                                                    >
                                                        <input
                                                            type='checkbox'
                                                            checked={checked}
                                                            disabled={isMandatory}
                                                            onChange={() => toggleMultiFeature(feat.id)}
                                                        />
                                                        <span className='variant-option-label'>{humanizeUvrIdentifier(feat.label)}</span>
                                                        <span className='variant-option-parts'>
                                                            {presenceInfo.badge}
                                                        </span>
                                                    </label>
                                                )
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </section>

                        {/* Parts Used (Plain-Language BOM) */}
                        {validation && (
                            <section className='variant-section'>
                                <button
                                    type='button'
                                    className='variant-bom-toggle'
                                    onClick={() => setShowBom(prev => !prev)}
                                >
                                    {showBom ? <ChevronDownIcon/> : <ChevronRightIcon/>}
                                    <span>Parts Used ({validation.bom.length} kits, {totalLeafParts} bricks)</span>
                                </button>

                                {showBom && (
                                    <div className='variant-bom-list'>
                                        {validation.bom.map(item => (
                                            <div key={item.moduleId} className='variant-bom-row'>
                                                <span className='variant-bom-qty'>{item.instances}×</span>
                                                <div className='variant-bom-info'>
                                                    <strong>{humanizeUvrIdentifier(item.label)}</strong>
                                                    <span className='variant-bom-plain'>{getPlainPartLabel(item.moduleId)}</span>
                                                </div>
                                                <span className='variant-bom-bricks'>
                                                    {item.totalLeafParts} brick{item.totalLeafParts === 1 ? '' : 's'}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </section>
                        )}
                    </div>
                </div>

                <div className='preview'>
                    <ModelView3D
                        ref={viewRef}
                        model={previewGroupRef.current}
                        compareModel={compareActive && compareReadyVersion >= 0 ? compareGroupRef.current : undefined}
                        splitRatio={compareActive ? compareSplitRatio : undefined}
                        update={sceneVersion + compareReadyVersion}
                        highlighted={highlightedPaths}
                        marked={markedPaths}
                        preserveOriginalOnMarked={displayMode === '150-ghost'}
                    />
                    {compareActive && comparePreset && (
                        <div className='variant-split-divider' style={{ left: `${compareSplitRatio * 100}%` }}/>
                    )}
                    <div className='variant-preview-hud'>
                        <span className='variant-hud-badge'>
                            {compareActive && comparePreset
                                ? `${currentDisplayLabel} ⇄ ${humanizeUvrIdentifier(comparePreset.name)}`
                                : displayMode === '100'
                                    ? `My Design · ${currentDisplayLabel}`
                                    : displayMode === '150-ghost'
                                        ? 'Ghost Preview'
                                        : 'All Parts'}
                        </span>
                        <button
                            type='button'
                            className='button fill white editor-icon-btn'
                            title='Reset 3D camera'
                            aria-label='Reset 3D camera'
                            onClick={() => viewRef.current?.resetCamera()}
                        >
                            <ResetCameraIcon/>
                        </button>
                    </div>
                </div>

                <nav className='workbench-landscape-rail' aria-label='Variant Studio navigation'>
                    <button
                        type='button'
                        className='workbench-rail-btn'
                        title='Back to builds'
                        onClick={() => {
                            void goBack()
                        }}
                    >
                        <BackIcon/>
                        <span>Back</span>
                    </button>
                    <button
                        type='button'
                        className={`workbench-rail-btn ${displayMode === '100' ? 'active' : ''}`}
                        title='Show only selected design'
                        onClick={() => setDisplayMode('100')}
                    >
                        <VariantsIcon/>
                        <span>Design</span>
                    </button>
                    <button
                        type='button'
                        className={`workbench-rail-btn ${displayMode === '150-ghost' ? 'active' : ''}`}
                        title='Show translucent ghost options'
                        onClick={() => setDisplayMode('150-ghost')}
                    >
                        <ShowIcon/>
                        <span>Ghost</span>
                    </button>
                    <button
                        type='button'
                        className={`workbench-rail-btn ${compareActive ? 'active' : ''}`}
                        title='Compare A vs. B in 3D split'
                        onClick={() => setCompareActive(prev => !prev)}
                    >
                        <ShowIcon/>
                        <span>Compare</span>
                    </button>
                    <button
                        type='button'
                        className='workbench-rail-btn'
                        disabled={!validation?.valid}
                        title='Save My Design'
                        onClick={() => openSaveModal('derive-100')}
                    >
                        <SaveIcon/>
                        <span>Save</span>
                    </button>
                </nav>
            </main>
            <EditorSaveModal
                isOpen={saveOpen}
                description={description}
                bump={bump}
                nextSemVer={nextSemVer}
                baseVersionLabel={`v${version.major}.${version.minor}.${version.patch}`}
                pendingOperationsCount={selectedFeatureIds.length}
                isSaving={isSaving}
                errorMessage={saveError}
                onDescriptionChange={setDescription}
                onBumpChange={setBump}
                onConfirmSave={handleConfirmSave}
                onCancel={() => setSaveOpen(false)}
            />
            <ProductFooter items={footerItems}/>
        </>
    )
}
