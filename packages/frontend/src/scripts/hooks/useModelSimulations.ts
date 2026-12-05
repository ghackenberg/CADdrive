import * as React from 'react'

import {
    CacheAPI,
    deserializeSimulationArtifact,
    serializeSimulationArtifact,
    SimulationClient
} from 'productboard-client'
import {
    SerializedSimulationArtifactData,
    SimulationArtifactData,
    SimulationCommentCreate,
    SimulationCommentRead,
    SimulationCommentUpdate,
    SimulationCreate,
    SimulationGravityPreset,
    SimulationPushLoadPreset,
    SimulationRead,
    SimulationSummary,
    SimulationVerdictLevel
} from 'productboard-common'

import { GRAVITY_PRESETS, PUSH_LOAD_PRESETS } from './useFemSimulation'
import { UserContext } from '../contexts/User'

export type SimulationSource = 'cloud' | 'draft'

export interface EditorSimulationDraft {
    draftId: string
    productId: string
    versionId: string | null
    operationId: string | null
    operationIndex: number | null
    operationLabel: string | null
    modelSignature: string
    title: string
    gravityPreset: SimulationGravityPreset
    pushLoadPreset: SimulationPushLoadPreset
    fixedPartIds: string[]
    verdictLevel: SimulationVerdictLevel
    headline: string
    hints: string[]
    summary: SimulationSummary
    artifact: SerializedSimulationArtifactData | null
    created: number
    updated: number
}

export interface SimulationListItem {
    id: string
    source: SimulationSource
    productId: string
    simulationId?: string
    draftId?: string
    userId?: string
    versionId: string | null
    operationId: string | null
    operationIndex: number | null
    operationLabel: string | null
    modelSignature: string
    title: string
    gravityPreset: SimulationGravityPreset
    pushLoadPreset: SimulationPushLoadPreset
    fixedPartIds: string[]
    verdictLevel: SimulationVerdictLevel
    headline: string
    hints: string[]
    summary: SimulationSummary
    hasArtifact: boolean
    commentCount: number
    created: number
    updated: number
}

export interface SaveSimulationRunInput {
    title?: string
    modelSignature: string
    gravityPreset: SimulationGravityPreset
    pushLoadPreset: SimulationPushLoadPreset
    fixedPartIds: string[]
    verdictLevel: SimulationVerdictLevel
    headline: string
    hints: string[]
    summary: SimulationSummary
    artifact?: SimulationArtifactData | null
    operationId?: string | null
    operationIndex?: number | null
    operationLabel?: string | null
}

export interface UseModelSimulationsOptions {
    hasUnsavedModelChanges?: boolean
    canCreateSimulation?: boolean
}

export interface UseModelSimulationsResult {
    simulations: SimulationListItem[]
    draftCount: number
    isSaving: boolean
    saveError: string | null
    loadingArtifactId: string | null
    artifactError: string | null
    canSaveToCloudNow: boolean
    saveSimulation: (input: SaveSimulationRunInput) => Promise<SimulationListItem | null>
    loadArtifact: (item: SimulationListItem) => Promise<SimulationArtifactData | null>
    deleteSimulation: (item: SimulationListItem) => Promise<void>
    commitDraftsToVersion: (targetVersionId: string) => Promise<SimulationRead[]>
    clearErrors: () => void
}

export interface UseSimulationCommentsResult {
    comments: SimulationCommentRead[] | undefined
    isSubmitting: boolean
    error: string | null
    addComment: (input: SimulationCommentCreate) => Promise<SimulationCommentRead | null>
    updateComment: (commentId: string, input: SimulationCommentUpdate) => Promise<SimulationCommentRead | null>
    deleteComment: (commentId: string) => Promise<boolean>
    clearError: () => void
}

export function buildSimulationDraftKey(productId: string, versionId: string): string {
    return `caddrive_editor_sim_draft_${productId}_${versionId || 'new'}`
}

function isValidSafeFirestoreId(value: unknown, maxLen: number): value is string {
    if (typeof value !== 'string') {
        return false
    }
    const trimmed = value.trim()
    return trimmed.length >= 1
        && trimmed.length <= maxLen
        && !trimmed.includes('/')
        && !trimmed.includes('\\')
        && !trimmed.includes('..')
}

export function sanitizeNullableSafeId(value: unknown, maxLen: number): string | null {
    if (typeof value !== 'string') {
        return null
    }
    const trimmed = value.trim()
    if (!trimmed || !isValidSafeFirestoreId(trimmed, maxLen)) {
        return null
    }
    return trimmed
}

export function sanitizeSimulationTitle(rawTitle: string | undefined, fallback: string): string {
    const clean = (rawTitle ?? '').replace(/\s+/g, ' ').trim()
    const chosen = clean || fallback.replace(/\s+/g, ' ').trim() || 'Strength test'
    return chosen.slice(0, 200)
}

export function buildDefaultSimulationTitle(input: {
    title?: string
    gravityPreset: SimulationGravityPreset
    pushLoadPreset: SimulationPushLoadPreset
    verdictLevel: SimulationVerdictLevel
    operationLabel?: string | null
}): string {
    const custom = (input.title ?? '').replace(/\s+/g, ' ').trim()
    if (custom) {
        return custom.slice(0, 200)
    }
    const gravityLabel = GRAVITY_PRESETS.find(item => item.id === input.gravityPreset)?.label ?? 'Earth (1×)'
    const pushEntry = PUSH_LOAD_PRESETS.find(item => item.id === input.pushLoadPreset)
    const pushLabel = pushEntry && pushEntry.id !== 'none' ? pushEntry.label : 'No top load'
    const verdictLabel = input.verdictLevel === 'green' ? 'Pass' : input.verdictLevel === 'yellow' ? 'Close' : 'Issue'
    const rawOp = (input.operationLabel ?? '').replace(/\s+/g, ' ').trim()
    const suffix = rawOp ? ` · ${rawOp}` : ''
    return sanitizeSimulationTitle(`${gravityLabel} · ${pushLabel} (${verdictLabel})${suffix}`, 'Strength test')
}

function normalizeNullableVersionId(versionId: string | null | undefined): string | null {
    if (!versionId || versionId === 'new') {
        return null
    }
    return sanitizeNullableSafeId(versionId, 64)
}

function normalizeOperationIndex(operationIndex: number | null | undefined): number | null {
    if (typeof operationIndex !== 'number' || !Number.isFinite(operationIndex)) {
        return null
    }
    const truncated = Math.trunc(operationIndex)
    if (truncated < 0 || truncated > 100000) {
        return null
    }
    return truncated
}

function getLocalStorage(): Storage | null {
    if (typeof localStorage === 'undefined') {
        return null
    }
    return localStorage
}

export function readSimulationDrafts(draftKey: string): EditorSimulationDraft[] {
    const storage = getLocalStorage()
    if (!storage || !draftKey) {
        return []
    }
    try {
        const raw = storage.getItem(draftKey)
        if (!raw) {
            return []
        }
        const parsed: unknown = JSON.parse(raw)
        if (!Array.isArray(parsed)) {
            return []
        }
        return parsed.filter((item): item is EditorSimulationDraft => (
            Boolean(item)
            && typeof item === 'object'
            && typeof (item as EditorSimulationDraft).draftId === 'string'
            && typeof (item as EditorSimulationDraft).title === 'string'
            && typeof (item as EditorSimulationDraft).created === 'number'
            && Boolean((item as EditorSimulationDraft).summary)
        ))
    } catch {
        return []
    }
}

export function persistSimulationDrafts(draftKey: string, drafts: EditorSimulationDraft[]): EditorSimulationDraft[] {
    const storage = getLocalStorage()
    if (!storage || !draftKey) {
        return drafts
    }

    if (drafts.length === 0) {
        try {
            storage.removeItem(draftKey)
        } catch {
            // ignore storage cleanup errors
        }
        return []
    }

    try {
        storage.setItem(draftKey, JSON.stringify(drafts))
        return drafts
    } catch {
        // QuotaExceededError fallback: strip artifacts from oldest drafts first, then newest if still needed.
        const working = drafts.map(d => ({ ...d }))
        const oldestOrder = working
            .map((draft, index) => ({ index, created: draft.created }))
            .sort((a, b) => a.created - b.created)

        for (const entry of oldestOrder) {
            if (!working[entry.index].artifact) {
                continue
            }
            working[entry.index] = {
                ...working[entry.index],
                artifact: null
            }
            try {
                storage.setItem(draftKey, JSON.stringify(working))
                return working
            } catch {
                // continue stripping older/remaining artifacts
            }
        }

        // Last resort: store metadata-only summary without any artifacts.
        const metadataOnly = working.map(d => ({ ...d, artifact: null }))
        try {
            storage.setItem(draftKey, JSON.stringify(metadataOnly))
        } catch {
            // ignore unrecoverable storage quota errors and keep in-memory state
        }
        return metadataOnly
    }
}

function mapCloudToItem(sim: SimulationRead): SimulationListItem {
    return {
        id: sim.simulationId,
        source: 'cloud',
        productId: sim.productId,
        simulationId: sim.simulationId,
        userId: sim.userId,
        versionId: sim.versionId ?? null,
        operationId: sim.operationId ?? null,
        operationIndex: sim.operationIndex ?? null,
        operationLabel: sim.operationLabel ?? null,
        modelSignature: sim.modelSignature || '',
        title: sim.title,
        gravityPreset: sim.gravityPreset,
        pushLoadPreset: sim.pushLoadPreset,
        fixedPartIds: Array.isArray(sim.fixedPartIds) ? sim.fixedPartIds : [],
        verdictLevel: sim.verdictLevel,
        headline: sim.headline,
        hints: Array.isArray(sim.hints) ? sim.hints : [],
        summary: sim.summary,
        hasArtifact: Boolean(sim.hasArtifact),
        commentCount: typeof sim.commentCount === 'number' ? sim.commentCount : 0,
        created: sim.created,
        updated: sim.updated
    }
}

function mapDraftToItem(draft: EditorSimulationDraft): SimulationListItem {
    return {
        id: draft.draftId,
        source: 'draft',
        productId: draft.productId,
        draftId: draft.draftId,
        versionId: draft.versionId ?? null,
        operationId: draft.operationId ?? null,
        operationIndex: draft.operationIndex ?? null,
        operationLabel: draft.operationLabel ?? null,
        modelSignature: draft.modelSignature || '',
        title: draft.title,
        gravityPreset: draft.gravityPreset,
        pushLoadPreset: draft.pushLoadPreset,
        fixedPartIds: Array.isArray(draft.fixedPartIds) ? draft.fixedPartIds : [],
        verdictLevel: draft.verdictLevel,
        headline: draft.headline,
        hints: Array.isArray(draft.hints) ? draft.hints : [],
        summary: draft.summary,
        hasArtifact: Boolean(draft.artifact),
        commentCount: 0,
        created: draft.created,
        updated: draft.updated
    }
}

function buildSimulationCreatePayload(
    input: SaveSimulationRunInput,
    targetVersionId: string | null
): SimulationCreate {
    const cleanLabel = typeof input.operationLabel === 'string' && input.operationLabel.trim()
        ? input.operationLabel.trim().slice(0, 255)
        : null

    return {
        versionId: normalizeNullableVersionId(targetVersionId),
        operationId: sanitizeNullableSafeId(input.operationId, 64),
        operationIndex: normalizeOperationIndex(input.operationIndex),
        operationLabel: cleanLabel,
        modelSignature: String(input.modelSignature || '').slice(0, 512),
        title: buildDefaultSimulationTitle({
            title: input.title,
            gravityPreset: input.gravityPreset,
            pushLoadPreset: input.pushLoadPreset,
            verdictLevel: input.verdictLevel,
            operationLabel: cleanLabel
        }),
        gravityPreset: input.gravityPreset,
        pushLoadPreset: input.pushLoadPreset,
        fixedPartIds: Array.isArray(input.fixedPartIds) ? input.fixedPartIds.slice(0, 500).map(String) : [],
        verdictLevel: input.verdictLevel,
        headline: String(input.headline || '').slice(0, 1000),
        hints: Array.isArray(input.hints) ? input.hints.slice(0, 50).map(String) : [],
        summary: input.summary
    }
}

function createDraftId(): string {
    return `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function useModelSimulations(
    productId: string,
    versionId: string,
    options?: UseModelSimulationsOptions
): UseModelSimulationsResult {
    const userContext = React.useContext(UserContext)
    const contextUser = userContext?.contextUser

    const hasUnsavedModelChanges = Boolean(options?.hasUnsavedModelChanges)
    const canCreateSimulation = Boolean(options?.canCreateSimulation)
    const canSaveToCloudNow = Boolean(productId && productId !== 'new' && versionId && versionId !== 'new' && !hasUnsavedModelChanges && canCreateSimulation)

    const draftKey = React.useMemo(
        () => (productId && productId !== 'new' ? buildSimulationDraftKey(productId, versionId) : ''),
        [productId, versionId]
    )

    const [cloudSimulations, setCloudSimulations] = React.useState<SimulationRead[]>(() => (
        productId && productId !== 'new'
            ? CacheAPI.getSimulations(productId).filter(sim => !sim.deleted)
            : []
    ))
    const [drafts, setDrafts] = React.useState<EditorSimulationDraft[]>(() => (
        draftKey ? readSimulationDrafts(draftKey) : []
    ))
    const [isSaving, setIsSaving] = React.useState(false)
    const [saveError, setSaveError] = React.useState<string | null>(null)
    const [loadingArtifactId, setLoadingArtifactId] = React.useState<string | null>(null)
    const [artifactError, setArtifactError] = React.useState<string | null>(null)

    const draftsRef = React.useRef(drafts)
    draftsRef.current = drafts
    const artifactCacheRef = React.useRef<Map<string, SimulationArtifactData>>(new Map())

    // Reset immediately on productId switch because CacheAPI.subscribeProductList does not emit immediately when cold.
    React.useEffect(() => {
        if (!productId || productId === 'new') {
            setCloudSimulations([])
            return undefined
        }
        const initial = CacheAPI.getSimulations(productId).filter(sim => !sim.deleted)
        setCloudSimulations(initial)
        return CacheAPI.subscribeSimulations(productId, list => {
            setCloudSimulations(list.filter(sim => !sim.deleted))
        })
    }, [contextUser, productId])

    React.useEffect(() => {
        setDrafts(draftKey ? readSimulationDrafts(draftKey) : [])
    }, [draftKey])

    React.useEffect(() => {
        artifactCacheRef.current.clear()
        setSaveError(null)
        setArtifactError(null)
        setLoadingArtifactId(null)
    }, [productId])

    const simulations = React.useMemo<SimulationListItem[]>(() => {
        const merged = [
            ...drafts.map(mapDraftToItem),
            ...cloudSimulations.map(mapCloudToItem)
        ]
        merged.sort((a, b) => b.created - a.created)
        return merged
    }, [cloudSimulations, drafts])

    const clearErrors = React.useCallback(() => {
        setSaveError(null)
        setArtifactError(null)
    }, [])

    const saveSimulation = React.useCallback(async (input: SaveSimulationRunInput): Promise<SimulationListItem | null> => {
        if (!productId || productId === 'new') {
            return null
        }
        setIsSaving(true)
        setSaveError(null)
        try {
            const payload = buildSimulationCreatePayload(input, versionId)
            if (canSaveToCloudNow) {
                const created = await SimulationClient.addSimulation(productId, payload, input.artifact ?? null)
                if (input.artifact) {
                    artifactCacheRef.current.set(`cloud:${created.simulationId}`, input.artifact)
                }
                return mapCloudToItem(created)
            }

            const now = Date.now()
            const serializedArtifact = input.artifact ? serializeSimulationArtifact(input.artifact) : null
            const newDraft: EditorSimulationDraft = {
                draftId: createDraftId(),
                productId,
                versionId: payload.versionId,
                operationId: payload.operationId,
                operationIndex: payload.operationIndex,
                operationLabel: payload.operationLabel,
                modelSignature: payload.modelSignature,
                title: payload.title,
                gravityPreset: payload.gravityPreset,
                pushLoadPreset: payload.pushLoadPreset,
                fixedPartIds: payload.fixedPartIds,
                verdictLevel: payload.verdictLevel,
                headline: payload.headline,
                hints: payload.hints,
                summary: payload.summary,
                artifact: serializedArtifact,
                created: now,
                updated: now
            }

            const nextDrafts = persistSimulationDrafts(draftKey, [newDraft, ...draftsRef.current])
            setDrafts(nextDrafts)
            const storedDraft = nextDrafts.find(item => item.draftId === newDraft.draftId) ?? newDraft
            if (input.artifact && storedDraft.artifact) {
                artifactCacheRef.current.set(`draft:${storedDraft.draftId}`, input.artifact)
            }
            return mapDraftToItem(storedDraft)
        } catch (err) {
            setSaveError(err instanceof Error ? err.message : 'Failed to save simulation')
            return null
        } finally {
            setIsSaving(false)
        }
    }, [canSaveToCloudNow, draftKey, productId, versionId])

    const loadArtifact = React.useCallback(async (item: SimulationListItem): Promise<SimulationArtifactData | null> => {
        setArtifactError(null)
        if (!item.hasArtifact) {
            return null
        }

        const cacheKey = `${item.source}:${item.id}`
        const cached = artifactCacheRef.current.get(cacheKey)
        if (cached) {
            return cached
        }

        if (item.source === 'draft') {
            const match = draftsRef.current.find(d => d.draftId === item.draftId || d.draftId === item.id)
            if (!match?.artifact) {
                setArtifactError('Saved draft does not include 3D overlay buffers. Re-run on current build to inspect in 3D.')
                return null
            }
            const deserialized = deserializeSimulationArtifact(match.artifact)
            artifactCacheRef.current.set(cacheKey, deserialized)
            return deserialized
        }

        if (!item.simulationId) {
            return null
        }

        setLoadingArtifactId(item.id)
        try {
            const fetched = await SimulationClient.getSimulationArtifact(productId, item.simulationId)
            artifactCacheRef.current.set(cacheKey, fetched)
            return fetched
        } catch (err) {
            setArtifactError(err instanceof Error ? err.message : 'Failed to load 3D simulation overlay')
            return null
        } finally {
            setLoadingArtifactId(prev => (prev === item.id ? null : prev))
        }
    }, [productId])

    const deleteSimulation = React.useCallback(async (item: SimulationListItem): Promise<void> => {
        setArtifactError(null)
        setSaveError(null)
        if (item.source === 'draft') {
            const targetId = item.draftId || item.id
            const nextDrafts = persistSimulationDrafts(
                draftKey,
                draftsRef.current.filter(d => d.draftId !== targetId)
            )
            setDrafts(nextDrafts)
            artifactCacheRef.current.delete(`draft:${targetId}`)
            return
        }
        if (item.simulationId) {
            await SimulationClient.deleteSimulation(productId, item.simulationId)
            artifactCacheRef.current.delete(`cloud:${item.simulationId}`)
        }
    }, [draftKey, productId])

    const commitDraftsToVersion = React.useCallback(async (targetVersionId: string): Promise<SimulationRead[]> => {
        const cleanVersionId = normalizeNullableVersionId(targetVersionId)
        if (!productId || productId === 'new' || !cleanVersionId) {
            return []
        }
        const currentDrafts = draftsRef.current.length > 0
            ? draftsRef.current
            : (draftKey ? readSimulationDrafts(draftKey) : [])
        if (currentDrafts.length === 0) {
            return []
        }

        const committed: SimulationRead[] = []
        const remaining: EditorSimulationDraft[] = []

        for (const draft of currentDrafts) {
            try {
                const payload: SimulationCreate = {
                    versionId: cleanVersionId,
                    operationId: sanitizeNullableSafeId(draft.operationId, 64),
                    operationIndex: normalizeOperationIndex(draft.operationIndex),
                    operationLabel: draft.operationLabel ? draft.operationLabel.slice(0, 255) : null,
                    modelSignature: String(draft.modelSignature || '').slice(0, 512),
                    title: sanitizeSimulationTitle(draft.title, 'Strength test'),
                    gravityPreset: draft.gravityPreset,
                    pushLoadPreset: draft.pushLoadPreset,
                    fixedPartIds: Array.isArray(draft.fixedPartIds) ? draft.fixedPartIds.slice(0, 500) : [],
                    verdictLevel: draft.verdictLevel,
                    headline: String(draft.headline || '').slice(0, 1000),
                    hints: Array.isArray(draft.hints) ? draft.hints.slice(0, 50) : [],
                    summary: draft.summary
                }
                const artifact = draft.artifact ? deserializeSimulationArtifact(draft.artifact) : null
                const created = await SimulationClient.addSimulation(productId, payload, artifact)
                committed.push(created)
                artifactCacheRef.current.delete(`draft:${draft.draftId}`)
            } catch {
                remaining.push(draft)
            }
        }

        const persisted = persistSimulationDrafts(draftKey, remaining)
        setDrafts(persisted)
        return committed
    }, [draftKey, productId])

    return {
        simulations,
        draftCount: drafts.length,
        isSaving,
        saveError,
        loadingArtifactId,
        artifactError,
        canSaveToCloudNow,
        saveSimulation,
        loadArtifact,
        deleteSimulation,
        commitDraftsToVersion,
        clearErrors
    }
}

export function sanitizeReferencedPartId(value: string | null | undefined): string | null {
    if (typeof value !== 'string') {
        return null
    }
    const trimmed = value.trim()
    if (!trimmed) {
        return null
    }
    return trimmed.slice(0, 128)
}

export function useSimulationComments(
    productId: string,
    simulationId: string | undefined
): UseSimulationCommentsResult {
    const userContext = React.useContext(UserContext)
    const contextUser = userContext?.contextUser

    const isValidTarget = Boolean(productId && productId !== 'new' && simulationId)
    const [comments, setComments] = React.useState<SimulationCommentRead[] | undefined>(() => (
        isValidTarget && simulationId
            ? CacheAPI.getSimulationComments(productId, simulationId)
                .filter(comment => !comment.deleted)
                .sort((a, b) => a.created - b.created)
            : undefined
    ))
    const [isSubmitting, setIsSubmitting] = React.useState(false)
    const [error, setError] = React.useState<string | null>(null)

    React.useEffect(() => {
        setError(null)
        if (!productId || productId === 'new' || !simulationId) {
            setComments(undefined)
            return undefined
        }
        const initial = CacheAPI.getSimulationComments(productId, simulationId)
            .filter(comment => !comment.deleted)
            .sort((a, b) => a.created - b.created)
        setComments(initial)

        return CacheAPI.subscribeSimulationComments(productId, simulationId, list => {
            setComments(
                list
                    .filter(comment => !comment.deleted)
                    .sort((a, b) => a.created - b.created)
            )
        })
    }, [contextUser, productId, simulationId])

    const clearError = React.useCallback(() => {
        setError(null)
    }, [])

    const addComment = React.useCallback(async (input: SimulationCommentCreate): Promise<SimulationCommentRead | null> => {
        if (!productId || productId === 'new' || !simulationId) {
            return null
        }
        const cleanText = (input.text ?? '').trim()
        if (!cleanText || cleanText.length > 20000) {
            setError(cleanText ? 'Comment exceeds 20,000 characters' : 'Please enter a comment first')
            return null
        }
        setIsSubmitting(true)
        setError(null)
        try {
            return await SimulationClient.addComment(productId, simulationId, {
                text: cleanText,
                referencedPartId: sanitizeReferencedPartId(input.referencedPartId),
                referencedOperationId: sanitizeNullableSafeId(input.referencedOperationId, 64)
            })
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to post comment')
            return null
        } finally {
            setIsSubmitting(false)
        }
    }, [productId, simulationId])

    const updateComment = React.useCallback(async (
        commentId: string,
        input: SimulationCommentUpdate
    ): Promise<SimulationCommentRead | null> => {
        if (!productId || productId === 'new' || !simulationId || !commentId) {
            return null
        }
        const cleanText = (input.text ?? '').trim()
        if (!cleanText || cleanText.length > 20000) {
            setError(cleanText ? 'Comment exceeds 20,000 characters' : 'Please enter a comment first')
            return null
        }
        setIsSubmitting(true)
        setError(null)
        try {
            return await SimulationClient.updateComment(productId, simulationId, commentId, {
                text: cleanText,
                ...(input.referencedPartId !== undefined
                    ? { referencedPartId: sanitizeReferencedPartId(input.referencedPartId) }
                    : {}),
                ...(input.referencedOperationId !== undefined
                    ? { referencedOperationId: sanitizeNullableSafeId(input.referencedOperationId, 64) }
                    : {})
            })
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to update comment')
            return null
        } finally {
            setIsSubmitting(false)
        }
    }, [productId, simulationId])

    const deleteComment = React.useCallback(async (commentId: string): Promise<boolean> => {
        if (!productId || productId === 'new' || !simulationId || !commentId) {
            return false
        }
        setIsSubmitting(true)
        setError(null)
        try {
            await SimulationClient.deleteComment(productId, simulationId, commentId)
            return true
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to delete comment')
            return false
        } finally {
            setIsSubmitting(false)
        }
    }, [productId, simulationId])

    return {
        comments,
        isSubmitting,
        error,
        addComment,
        updateComment,
        deleteComment,
        clearError
    }
}
