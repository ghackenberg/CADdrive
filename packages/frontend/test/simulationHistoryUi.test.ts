import assert from 'node:assert/strict'
import * as crypto from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { BoxGeometry, Euler, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three'

import {
    deserializeSimulationArtifact,
    serializeSimulationArtifact
} from 'productboard-client'
import {
    CacheAPI
} from 'productboard-client'
import {
    MemberRead,
    SimulationArtifactData,
    SimulationCommentRead,
    SimulationSummary,
    UserRead,
    VersionRead
} from 'productboard-common'
import { FemPartInput, FemSimulationResult } from 'productboard-fem'
import {
    ColorOperation,
    DeleteOperation,
    InsertOperation,
    MoveOperation,
    RotateOperation
} from 'productboard-ldraw'

import {
    formatSimulationVerdictLabel,
    HistoryTreeDrawer,
    resolveOperationSimulationsMap
} from '../src/scripts/components/editor/HistoryTreeDrawer'
import { SimulationCommentsThread } from '../src/scripts/components/editor/SimulationCommentsThread'
import { SimulationDetailView } from '../src/scripts/components/editor/SimulationDetailView'
import { SimulationHistoryList } from '../src/scripts/components/editor/SimulationHistoryList'
import { buildFemEditorSlotBundle, SimulationPanel } from '../src/scripts/components/editor/SimulationPanel'
import type { EditorSlotBridge } from '../src/scripts/components/views/ProductVersionEditor'
import { formatDateHourMinute } from '../src/scripts/functions/time'
import {
    computeFemPartsSignature,
    FemFeedbackSummary,
    sha256Hex,
    UseFemSimulationResult
} from '../src/scripts/hooks/useFemSimulation'
import {
    buildDefaultSimulationTitle,
    buildSimulationDraftKey,
    EditorSimulationDraft,
    persistSimulationDrafts,
    readSimulationDrafts,
    sanitizeNullableSafeId,
    sanitizeReferencedPartId,
    sanitizeSimulationTitle,
    SimulationListItem,
    UseModelSimulationsResult
} from '../src/scripts/hooks/useModelSimulations'

const IDENTITY_ORIENTATION = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
]

function resolveFrontendSrcFile(...segments: string[]): string {
    const candidates = [
        path.resolve(__dirname, '..', '..', '..', 'src', ...segments),
        path.resolve(__dirname, '..', 'src', ...segments)
    ]
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return fs.readFileSync(candidate, 'utf8')
        }
    }
    throw new Error(`Could not locate src/${segments.join('/')} from ${__dirname}`)
}

function makeSummary(overrides: Partial<SimulationSummary> = {}): SimulationSummary {
    return {
        partCount: 4,
        nodeCount: 120,
        condensedNodeCount: 96,
        elementCount: 36,
        dofCount: 288,
        studConnectionCount: 12,
        overloadedStudCount: 0,
        overloadedPartCount: 0,
        overloadedPartIds: [],
        disconnectedPartIds: [],
        fixedPartIds: ['part-1'],
        maxDisplacementMm: 0.14,
        maxDisplacementZMinMm: -0.14,
        maxDisplacementZMaxMm: 0.02,
        maxVonMisesMpa: 1.25,
        maxStudForceN: 0.45,
        maxStudForceZMinN: -0.45,
        maxStudForceZMaxN: 0.1,
        overloaded: false,
        converged: true,
        iterations: 18,
        residualRatio: 1e-7,
        totalAppliedForceN: [0, 0, -2.5],
        totalSupportReactionN: [0, 0, 2.5],
        equilibriumErrorN: 1e-6,
        partSummaries: [],
        ...overrides
    }
}

function makeArtifact(overrides: Partial<FemSimulationResult> = {}): FemSimulationResult {
    return {
        status: 'completed',
        cancelled: false,
        summary: makeSummary(),
        surface: {
            coordinateSpace: 'fem-mm',
            positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0]),
            displacements: new Float32Array([0, 0, -0.05, 0, 0, -0.1, 0, 0, -0.14]),
            stressValues: new Float32Array([0.1, 0.2, 0.3]),
            vonMisesMpa: new Float32Array([0.4, 0.8, 1.2]),
            indices: new Uint32Array([0, 1, 2]),
            quads: new Uint32Array([0, 1, 2, 0]),
            studMarkers: new Float32Array([0, 0, 8]),
            vertexPartIndices: new Uint32Array([0, 0, 0]),
            vertexGlobalNodeIds: new Uint32Array([1, 2, 3])
        },
        fields: {
            displacements: new Float64Array([0, 0, -0.14]),
            vonMisesNodeMpa: new Float64Array([1.25]),
            nodalReactions: new Float64Array([0, 0, 2.5]),
            studForces: []
        },
        ...overrides
    }
}

function makeVersion(
    versionId: string,
    major: number,
    minor: number,
    patch: number,
    created: number,
    deleted = 0
): VersionRead {
    return {
        userId: 'eng-1',
        productId: 'prod-1',
        versionId,
        created,
        updated: created,
        deleted,
        modelType: 'ldraw-model',
        deltaType: 'ldraw-delta',
        imageType: 'png',
        baseVersionIds: [],
        major,
        minor,
        patch,
        description: `Version ${major}.${minor}.${patch}`
    }
}

function makeUser(overrides: Partial<UserRead> = {}): UserRead {
    return {
        userId: 'eng-1',
        created: 1000,
        updated: 2000,
        deleted: 0,
        email: 'alice@example.com',
        name: 'Alice Engineer',
        pictureId: '',
        emailNotification: true,
        consent: true,
        ...overrides
    }
}

function makeMember(overrides: Partial<MemberRead> = {}): MemberRead {
    return {
        productId: 'prod-1',
        memberId: 'mem-1',
        userId: 'eng-1',
        role: 'engineer',
        created: 1000,
        updated: 2000,
        deleted: 0,
        ...overrides
    }
}

function makeSimulationItem(overrides: Partial<SimulationListItem> = {}): SimulationListItem {
    return {
        id: 'sim-1',
        source: 'cloud',
        productId: 'prod-1',
        simulationId: 'sim-1',
        userId: 'eng-1',
        versionId: 'ver-1',
        operationId: 'op-1',
        operationIndex: 0,
        operationLabel: 'Step 1: Added brick',
        modelSignature: 'fem1:4:sig-a',
        title: 'Cantilever Baseline',
        gravityPreset: 'normal',
        pushLoadPreset: 'none',
        fixedPartIds: ['part-1'],
        verdictLevel: 'green',
        headline: 'Super sturdy! Your build holds rock solid.',
        hints: ['All studs hold together safely.'],
        summary: makeSummary(),
        hasArtifact: true,
        commentCount: 0,
        created: 1700000000000,
        updated: 1700000000000,
        ...overrides
    }
}

function makeDraftRecord(overrides: Partial<EditorSimulationDraft> = {}): EditorSimulationDraft {
    return {
        draftId: 'draft-1',
        productId: 'prod-1',
        versionId: 'ver-1',
        operationId: 'op-1',
        operationIndex: 0,
        operationLabel: 'Step 1: Added brick',
        modelSignature: 'fem1:4:sig-a',
        title: 'Local Draft Run',
        gravityPreset: 'normal',
        pushLoadPreset: 'apple',
        fixedPartIds: ['part-1'],
        verdictLevel: 'yellow',
        headline: 'It holds — though the yellow spots are working hard!',
        hints: ['Yellow bricks are carrying a strong load.'],
        summary: makeSummary(),
        artifact: serializeSimulationArtifact(makeArtifact()),
        created: 1700001000000,
        updated: 1700001000000,
        ...overrides
    }
}

function makeFemSimulationStub(overrides: Partial<UseFemSimulationResult> = {}): UseFemSimulationResult {
    const feedback: FemFeedbackSummary = {
        level: 'green',
        headline: 'Super sturdy! Your build holds rock solid.',
        hints: ['All studs hold together safely.'],
        overloadedStudCount: 0,
        disconnectedCount: 0,
        partCount: 2
    }
    return {
        parts: [
            { id: 'part-1', name: '3001.dat', position: { x: 0, y: 0, z: 0 }, orientation: IDENTITY_ORIENTATION },
            { id: 'part-2', name: '3001.dat', position: { x: 40, y: 0, z: 0 }, orientation: IDENTITY_ORIENTATION }
        ],
        descriptors: [
            { id: 'part-1', name: '3001.dat', label: '2×4 Brick #1', catalogMatched: true },
            { id: 'part-2', name: '3001.dat', label: '2×4 Brick #2', catalogMatched: true }
        ],
        partCount: 2,
        modelSignature: 'fem1:2:current',
        gravityPreset: 'normal',
        setGravityPreset: () => {},
        pushLoadPreset: 'none',
        setPushLoadPreset: () => {},
        fixedPartIds: ['part-1'],
        toggleFixedPart: () => {},
        toggleFixedForObjects: () => {},
        areObjectsFixed: () => false,
        resolveObjectPartIds: objs => objs.map(o => String(o.userData['id'] || '')).filter(Boolean),
        clearFixedParts: () => {},
        warpScale: 10,
        setWarpScale: () => {},
        ghostMode: true,
        setGhostMode: () => {},
        overlayVisible: true,
        setOverlayVisible: () => {},
        wiggleActive: false,
        setWiggleActive: () => {},
        toggleWiggle: () => {},
        showSupportHint: false,
        setShowSupportHint: () => {},
        hasSupportHint: false,
        hoveredPartId: null,
        setHoveredPartId: () => {},
        hasStaleResult: false,
        colorMode: 'traffic',
        setColorMode: () => {},
        status: 'done',
        progress: { phase: 'done', progressPct: 100, message: 'Done!' },
        progressPct: 100,
        progressMessage: 'Done!',
        result: makeArtifact(),
        feedback,
        errorMessage: null,
        startSimulation: () => {},
        rerunWithConfig: () => {},
        applyPersistedResult: () => true,
        stopSimulation: () => {},
        resetSimulation: () => {},
        disposeActiveOverlay: () => {},
        prepareSave: () => {},
        ...overrides
    }
}

function makeModelSimulationsStub(overrides: Partial<UseModelSimulationsResult> = {}): UseModelSimulationsResult {
    return {
        simulations: [],
        draftCount: 0,
        isSaving: false,
        saveError: null,
        loadingArtifactId: null,
        artifactError: null,
        canSaveToCloudNow: false,
        saveSimulation: async () => null,
        loadArtifact: async () => null,
        deleteSimulation: async () => {},
        commitDraftsToVersion: async () => [],
        clearErrors: () => {},
        ...overrides
    }
}

function makeOps(): [InsertOperation, MoveOperation] {
    return [
        new InsertOperation(
            'op-1',
            'eng-1',
            'ver-1',
            1000,
            ['part-1'],
            ['3001.dat'],
            ['4'],
            [new Vector3(0, 0, 0)],
            [new Euler(0, 0, 0)]
        ),
        new MoveOperation(
            'op-2',
            'eng-1',
            'ver-2',
            2000,
            ['part-2'],
            new Vector3(20, 0, 0)
        )
    ]
}

test('sha256Hex and computeFemPartsSignature produce deterministic <=512B digests sensitive to layout and >=20 parts', () => {
    for (const sample of ['', 'abc', 'Brick 2×4 🚀']) {
        const expected = crypto.createHash('sha256').update(sample, 'utf8').digest('hex')
        assert.equal(sha256Hex(sample), expected)
    }

    assert.equal(computeFemPartsSignature([]), '')

    const baseParts: FemPartInput[] = [
        { id: 'p1', name: '3001.dat', position: { x: 0, y: 0, z: 0 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p2', name: '3004.dat', position: { x: 20, y: -24, z: 0 }, orientation: IDENTITY_ORIENTATION }
    ]
    const sigA1 = computeFemPartsSignature(baseParts)
    const sigA2 = computeFemPartsSignature([
        { id: 'p1', name: '3001.dat', position: { x: 0, y: 0, z: 0 }, orientation: [...IDENTITY_ORIENTATION] },
        { id: 'p2', name: '3004.dat', position: { x: 20, y: -24, z: 0 }, orientation: [...IDENTITY_ORIENTATION] }
    ])
    assert.equal(sigA1, sigA2)
    assert.match(sigA1, /^fem1:2:[0-9a-f]{64}$/)

    const movedSig = computeFemPartsSignature([
        baseParts[0],
        { ...baseParts[1], position: { x: 20.5, y: -24, z: 0 } }
    ])
    assert.notEqual(movedSig, sigA1)

    const renamedSig = computeFemPartsSignature([
        baseParts[0],
        { ...baseParts[1], name: '3005.dat' }
    ])
    assert.notEqual(renamedSig, sigA1)

    const manyParts: FemPartInput[] = Array.from({ length: 25 }, (_, idx) => ({
        id: `part-${idx + 1}`,
        name: idx % 2 === 0 ? '3001.dat' : '3004.dat',
        position: { x: idx * 20, y: -(idx % 3) * 24, z: (idx % 5) * 10 },
        orientation: IDENTITY_ORIENTATION,
        bboxLdu: { min: { x: -10, y: -12, z: -10 }, max: { x: 10, y: 0, z: 10 } }
    }))
    const sig25 = computeFemPartsSignature(manyParts)
    assert.match(sig25, /^fem1:25:[0-9a-f]{64}$/)
    assert.ok(Buffer.byteLength(sig25, 'utf8') <= 512)
})

test('useModelSimulations helpers sanitize fields, serialize artifacts, and recover from QuotaExceededError', () => {
    assert.equal(buildSimulationDraftKey('prod-9', 'ver-4'), 'caddrive_editor_sim_draft_prod-9_ver-4')
    assert.equal(buildSimulationDraftKey('prod-9', ''), 'caddrive_editor_sim_draft_prod-9_new')

    assert.equal(sanitizeSimulationTitle('   Bridge   Load\tTest  ', 'Fallback'), 'Bridge Load Test')
    assert.equal(sanitizeSimulationTitle('   ', '  My   Fallback '), 'My Fallback')
    assert.equal(sanitizeSimulationTitle('', '   '), 'Strength test')
    assert.equal(sanitizeSimulationTitle('a'.repeat(250), 'Fallback').length, 200)

    assert.equal(
        buildDefaultSimulationTitle({
            gravityPreset: 'heavy',
            pushLoadPreset: 'book',
            verdictLevel: 'red',
            operationLabel: 'Step 2: Moved brick'
        }),
        'Heavy Planet (40×) · Book (Issue) · Step 2: Moved brick'
    )
    assert.equal(
        buildDefaultSimulationTitle({
            gravityPreset: 'normal',
            pushLoadPreset: 'none',
            verdictLevel: 'green'
        }),
        'Earth (1×) · No top load (Pass)'
    )
    assert.equal(
        buildDefaultSimulationTitle({
            title: '   Custom   Title  ',
            gravityPreset: 'super',
            pushLoadPreset: 'apple',
            verdictLevel: 'yellow'
        }),
        'Custom Title'
    )

    assert.equal(sanitizeNullableSafeId('  op-42  ', 64), 'op-42')
    assert.equal(sanitizeNullableSafeId('', 64), null)
    assert.equal(sanitizeNullableSafeId('..', 64), null)
    assert.equal(sanitizeNullableSafeId('bad/id', 64), null)
    assert.equal(sanitizeNullableSafeId('bad\\id', 64), null)
    assert.equal(sanitizeNullableSafeId('x'.repeat(65), 64), null)
    assert.equal(sanitizeNullableSafeId(null, 64), null)

    assert.equal(sanitizeReferencedPartId('  part-99  '), 'part-99')
    assert.equal(sanitizeReferencedPartId('   '), null)
    assert.equal(sanitizeReferencedPartId(undefined), null)
    assert.equal(sanitizeReferencedPartId('p'.repeat(160))?.length, 128)

    // TypedArray round-trip via register-workspaces CLIENT_STUB
    const rawArtifact: SimulationArtifactData = makeArtifact()
    const serialized = serializeSimulationArtifact(rawArtifact)
    assert.ok(Array.isArray(serialized.surface.positions))
    assert.ok(Array.isArray(serialized.fields.displacements))
    const deserialized = deserializeSimulationArtifact(serialized)
    assert.ok(deserialized.surface.positions instanceof Float32Array)
    assert.ok(deserialized.surface.indices instanceof Uint32Array)
    assert.ok(deserialized.fields.displacements instanceof Float64Array)
    assert.deepEqual(Array.from(deserialized.surface.indices), [0, 1, 2])

    // Without localStorage, draft helpers stay safe
    assert.deepEqual(readSimulationDrafts('any-key'), [])

    const globalObj = globalThis as { localStorage?: Storage }
    const hadLocalStorage = Object.prototype.hasOwnProperty.call(globalObj, 'localStorage')
    const prevLocalStorage = globalObj.localStorage

    try {
        const store = new Map<string, string>()
        let quotaMode: 'none' | 'single-artifact' | 'no-artifacts' = 'none'

        const mockStorage: Storage = {
            get length() {
                return store.size
            },
            clear() {
                store.clear()
            },
            key(index: number) {
                return Array.from(store.keys())[index] ?? null
            },
            getItem(key: string) {
                return store.get(key) ?? null
            },
            removeItem(key: string) {
                store.delete(key)
            },
            setItem(key: string, value: string) {
                if (quotaMode !== 'none') {
                    const parsed = JSON.parse(value) as EditorSimulationDraft[]
                    const artifactCount = parsed.filter(d => d.artifact !== null).length
                    if (quotaMode === 'single-artifact' && artifactCount > 1) {
                        const err = new Error('QuotaExceededError')
                        err.name = 'QuotaExceededError'
                        throw err
                    }
                    if (quotaMode === 'no-artifacts' && artifactCount > 0) {
                        const err = new Error('QuotaExceededError')
                        err.name = 'QuotaExceededError'
                        throw err
                    }
                }
                store.set(key, value)
            }
        }

        globalObj.localStorage = mockStorage
        const key = buildSimulationDraftKey('prod-1', 'ver-1')

        // Corrupt / non-array payloads return []
        store.set(key, '{bad json')
        assert.deepEqual(readSimulationDrafts(key), [])
        store.set(key, JSON.stringify({ notAnArray: true }))
        assert.deepEqual(readSimulationDrafts(key), [])

        const oldDraft = makeDraftRecord({ draftId: 'draft-old', created: 1000, title: 'Oldest' })
        const newDraft = makeDraftRecord({ draftId: 'draft-new', created: 2000, title: 'Newest' })

        // First: normal persistence & read back
        const normalSaved = persistSimulationDrafts(key, [newDraft, oldDraft])
        assert.equal(normalSaved.length, 2)
        assert.equal(readSimulationDrafts(key).length, 2)

        // QuotaExceededError fallback 1: strips oldest draft artifact first, preserves newest artifact
        quotaMode = 'single-artifact'
        const strippedOldest = persistSimulationDrafts(key, [newDraft, oldDraft])
        const resOld = strippedOldest.find(d => d.draftId === 'draft-old')
        const resNew = strippedOldest.find(d => d.draftId === 'draft-new')
        assert.equal(resOld?.artifact, null)
        assert.ok(resNew?.artifact !== null)
        assert.equal(readSimulationDrafts(key).find(d => d.draftId === 'draft-old')?.artifact, null)
        assert.ok(readSimulationDrafts(key).find(d => d.draftId === 'draft-new')?.artifact !== null)

        // QuotaExceededError fallback 2: strips all artifacts to metadata-only when even 1 artifact exceeds quota
        quotaMode = 'no-artifacts'
        const metadataOnly = persistSimulationDrafts(key, [newDraft, oldDraft])
        assert.equal(metadataOnly.length, 2)
        assert.equal(metadataOnly.every(d => d.artifact === null), true)
        assert.equal(readSimulationDrafts(key).every(d => d.artifact === null), true)
        assert.equal(readSimulationDrafts(key)[0].title, 'Newest')

        // Empty list clears key
        quotaMode = 'none'
        assert.deepEqual(persistSimulationDrafts(key, []), [])
        assert.equal(store.has(key), false)
    } finally {
        if (hadLocalStorage) {
            globalObj.localStorage = prevLocalStorage
        } else {
            delete globalObj.localStorage
        }
    }
})

test('SimulationPanel and buildFemEditorSlotBundle SSR: actions, RBAC save box, stale banner, History badge, and 3D highlight path', () => {
    const ops = makeOps()
    const savedItems = [
        makeSimulationItem({ id: 'sim-1', title: 'Run 1' }),
        makeSimulationItem({ id: 'sim-2', title: 'Run 2' })
    ]

    // Editable state with unsaved changes -> Save box + draft note + operation placeholder + History badge
    const editableHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SimulationPanel, {
            simulation: makeFemSimulationStub({ status: 'done', hasStaleResult: false }),
            selectedObjects: [],
            productId: 'prod-1',
            versionId: 'ver-1',
            operations: ops,
            effectiveOperationIndex: 0,
            hasUnsavedChanges: true,
            canCreateSimulation: true,
            modelSimulations: makeModelSimulationsStub({
                simulations: savedItems,
                canSaveToCloudNow: false
            })
        })
    )
    assert.ok(editableHtml.includes('New Run'))
    assert.ok(editableHtml.includes('History'))
    assert.ok(editableHtml.includes('<span class="sig-tab-badge">2</span>'))
    assert.ok(editableHtml.includes('Save to History'))
    assert.ok(editableHtml.includes('placeholder="Earth (1×) · No top load (Pass) · Step 1: Added brick"'))
    assert.ok(editableHtml.includes('Saves as a local draft until you save a version snapshot.'))

    // Read-only customer / viewer -> Save to History box hidden
    const readOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SimulationPanel, {
            simulation: makeFemSimulationStub({ status: 'done' }),
            selectedObjects: [],
            productId: 'prod-1',
            versionId: 'ver-1',
            hasUnsavedChanges: false,
            canCreateSimulation: false,
            modelSimulations: makeModelSimulationsStub({
                simulations: savedItems,
                canSaveToCloudNow: false
            })
        })
    )
    assert.equal(readOnlyHtml.includes('Save to History'), false)
    assert.equal(readOnlyHtml.includes('fem-save-box'), false)

    // Done + stale result -> banner + Re-run on current build
    const staleHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SimulationPanel, {
            simulation: makeFemSimulationStub({ status: 'done', hasStaleResult: true }),
            selectedObjects: [],
            productId: 'prod-1',
            versionId: 'ver-1',
            canCreateSimulation: true,
            modelSimulations: makeModelSimulationsStub({
                simulations: savedItems,
                canSaveToCloudNow: true
            })
        })
    )
    assert.ok(staleHtml.includes('Viewing a saved run from an earlier brick layout.'))
    assert.ok(staleHtml.includes('Re-run on current build'))
    assert.equal(staleHtml.includes('Saves as a local draft'), false)

    // buildFemEditorSlotBundle exercises collectObjectPathsByIds (functions/editor -> loaders/ldraw -> three/examples/jsm)
    const modelGroup = new Group()
    const brickObj = new Group()
    brickObj.name = '3001.dat'
    brickObj.userData['id'] = 'part-1'
    brickObj.add(new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial()))
    modelGroup.add(brickObj)

    const bridge: EditorSlotBridge = {
        productId: 'prod-1',
        versionId: 'ver-1',
        model: modelGroup,
        revision: 1,
        modelRevision: 1,
        selection: { parts: [brickObj], part: brickObj },
        availableMaterials: undefined,
        selectedMaterial: undefined,
        activeInspectorTab: null,
        isInspectorOpen: true,
        isCompactLayout: false,
        isReadOnly: false,
        applyDocument: async () => {},
        mutateModel: () => {},
        clearSelection: () => {},
        selectPartById: () => {},
        openInspectorTab: () => {},
        toggleInspectorTab: () => {},
        closeInspector: () => {},
        resetCamera: () => {},
        canCreateSimulation: true,
        canComment: true,
        canModerateComments: false,
        currentUserId: 'eng-1'
    }
    const redSim = makeFemSimulationStub({
        hoveredPartId: 'part-1',
        feedback: {
            level: 'red',
            headline: 'Careful! Too much push here — red studs might pop off.',
            hints: ['Add support'],
            overloadedStudCount: 1,
            disconnectedCount: 0,
            partCount: 2
        }
    })
    const bundle = buildFemEditorSlotBundle(
        bridge,
        redSim,
        makeModelSimulationsStub({ simulations: savedItems })
    )
    assert.equal(bundle.extraHistoryTabs, undefined)
    assert.equal(bundle.extraPaletteTabs?.length, 1)
    assert.equal(bundle.extraPaletteTabs?.[0].id, 'simulation')
    assert.equal(bundle.extraPaletteTabs?.[0].badge, '!')
    assert.ok((bundle.highlightedPaths?.length ?? 0) > 0)

    const pinActionHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(React.Fragment, null, bundle.extraSelectionActions)
    )
    assert.ok(pinActionHtml.includes('Pin Brick'))

    const bundlePanelHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(React.Fragment, null, bundle.extraPaletteTabs?.[0].render())
    )
    assert.ok(bundlePanelHtml.includes('Save to History'))
})

test('SimulationHistoryList SSR renders empty state, filter badges, and Draft/Version/Current/Comment cards', () => {
    const emptyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SimulationHistoryList, {
            simulations: [],
            currentVersionId: 'ver-1',
            currentModelSignature: 'fem1:2:current',
            onSelectSimulation: () => {},
            onGoToNewRun: () => {}
        })
    )
    assert.ok(emptyHtml.includes('No saved simulations yet'))
    assert.ok(emptyHtml.includes('Go to New Run'))

    const versions = [
        makeVersion('ver-1', 0, 1, 0, 1700000000000),
        makeVersion('ver-2', 0, 2, 0, 1700002000000)
    ]
    const items: SimulationListItem[] = [
        makeSimulationItem({
            id: 'draft-1',
            source: 'draft',
            simulationId: undefined,
            draftId: 'draft-1',
            versionId: 'ver-1',
            modelSignature: 'fem1:2:current',
            verdictLevel: 'red',
            title: 'Draft Failure Run',
            headline: 'Studs overloaded',
            created: 1700003000000
        }),
        makeSimulationItem({
            id: 'sim-1',
            source: 'cloud',
            versionId: 'ver-1',
            modelSignature: 'fem1:2:older',
            verdictLevel: 'green',
            title: 'Snapshot 1 Pass',
            commentCount: 1,
            created: 1700002000000
        }),
        makeSimulationItem({
            id: 'sim-2',
            source: 'cloud',
            versionId: 'ver-2',
            modelSignature: 'fem1:2:oldest',
            verdictLevel: 'yellow',
            title: 'Snapshot 2 Close',
            commentCount: 3,
            created: 1700001000000
        })
    ]

    const listHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SimulationHistoryList, {
            simulations: items,
            versions,
            currentVersionId: 'ver-1',
            currentModelSignature: 'fem1:2:current',
            selectedSimulationId: 'sim-1',
            onSelectSimulation: () => {}
        })
    )

    assert.ok(listHtml.includes('All</span><span class="sig-tab-badge">3</span>'))
    assert.ok(listHtml.includes('This Snapshot</span><span class="sig-tab-badge">2</span>'))
    assert.ok(listHtml.includes('Issues</span><span class="sig-tab-badge">2</span>'))
    assert.ok(listHtml.includes('<span class="fem-history-badge is-draft">Draft</span>'))
    assert.ok(listHtml.includes('<span class="fem-history-badge is-version">v0.1.0</span>'))
    assert.ok(listHtml.includes('<span class="fem-history-badge is-version">v0.2.0</span>'))
    assert.ok(listHtml.includes('<span class="fem-history-badge is-current">Current</span>'))
    assert.ok(listHtml.includes('1 comment'))
    assert.ok(listHtml.includes('3 comments'))
    assert.ok(listHtml.includes('is-selected" aria-pressed="true"'))
    assert.ok(listHtml.includes(formatDateHourMinute(new Date(1700003000000))))
})

test('SimulationDetailView SSR renders metrics, overlay/re-run, Jump to Step, Open Snapshot, and RBAC Delete', () => {
    const ops = makeOps()
    const versions = [
        makeVersion('ver-1', 0, 1, 0, 1700000000000),
        makeVersion('ver-2', 0, 2, 0, 1700002000000),
        makeVersion('ver-deleted', 0, 3, 0, 1700003000000, 99999)
    ]

    const origGetUser = CacheAPI.getUser
    const origGetMembers = CacheAPI.getMembers
    try {
        CacheAPI.getUser = (id: string) => (
            id === 'eng-1' ? makeUser({ userId: 'eng-1', name: 'Alice Engineer' }) : undefined
        )
        CacheAPI.getMembers = () => [makeMember({ userId: 'eng-1', role: 'engineer' })]

        // Cross-snapshot cloud simulation matched by operationId -> Jump to Step + Open Snapshot + 3 metrics
        const crossSnapshotCloud = makeSimulationItem({
            id: 'sim-cross',
            simulationId: 'sim-cross',
            userId: 'eng-1',
            versionId: 'ver-1',
            operationId: 'op-2',
            operationIndex: 9,
            modelSignature: 'fem1:2:current',
            hasArtifact: true,
            summary: makeSummary({ partCount: 7, maxDisplacementMm: 1.234, overloadedPartCount: 2 })
        })

        const ownerHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(SimulationDetailView, {
                item: crossSnapshotCloud,
                versions,
                currentVersionId: 'ver-2',
                currentModelSignature: 'fem1:2:current',
                currentPartCount: 7,
                operations: ops,
                canCreateSimulation: true,
                canComment: true,
                canModerateComments: false,
                currentUserId: 'eng-1',
                onBack: () => {},
                onApplyOverlay: () => {},
                onRerun: () => {},
                onDelete: () => {},
                onJumpToOperation: () => {},
                onOpenSnapshot: () => {}
            })
        )

        assert.ok(ownerHtml.includes('Bricks</span><span class="fem-detail-metric-value">7</span>'))
        assert.ok(ownerHtml.includes('Max Bend</span><span class="fem-detail-metric-value">1.23 mm</span>'))
        assert.ok(ownerHtml.includes('Overloaded</span><span class="fem-detail-metric-value">2</span>'))
        assert.ok(ownerHtml.includes('Apply 3D Overlay'))
        assert.ok(ownerHtml.includes('Re-run on current build'))
        assert.ok(ownerHtml.includes('Jump to Step'))
        assert.ok(ownerHtml.includes('Build step: Step 2: Moved brick'))
        assert.ok(ownerHtml.includes('Open Snapshot (v0.1.0)'))
        assert.ok(ownerHtml.includes('aria-label="Delete saved simulation"'))
        assert.ok(ownerHtml.includes('Alice Engineer'))

        // Snapshot-local operationIndex fallback when operationId does not match
        const localIndexFallbackItem = makeSimulationItem({
            id: 'sim-local',
            simulationId: 'sim-local',
            userId: 'eng-1',
            versionId: 'ver-2',
            operationId: 'op-unknown',
            operationIndex: 0,
            hasArtifact: false
        })
        const localFallbackHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(SimulationDetailView, {
                item: localIndexFallbackItem,
                versions,
                currentVersionId: 'ver-2',
                currentModelSignature: 'fem1:2:other',
                currentPartCount: 0,
                operations: ops,
                canCreateSimulation: true,
                canComment: true,
                canModerateComments: false,
                currentUserId: 'eng-2',
                onBack: () => {},
                onApplyOverlay: () => {},
                onRerun: () => {},
                onDelete: () => {},
                onJumpToOperation: () => {},
                onOpenSnapshot: () => {}
            })
        )
        assert.ok(localFallbackHtml.includes('Jump to Step'))
        assert.ok(localFallbackHtml.includes('Build step: Step 1: Added brick'))
        assert.equal(localFallbackHtml.includes('Open Snapshot'), false)
        assert.equal(localFallbackHtml.includes('Apply 3D Overlay'), false)
        assert.equal(localFallbackHtml.includes('Re-run on current build'), false)
        // Second engineer cannot delete another user's cloud simulation
        assert.equal(localFallbackHtml.includes('aria-label="Delete saved simulation"'), false)

        // Cross-snapshot fallback must NOT use foreign operationIndex, and deleted target snapshot hides Open Snapshot
        const foreignNoIdItem = makeSimulationItem({
            id: 'sim-deleted-target',
            simulationId: 'sim-deleted-target',
            userId: 'eng-1',
            versionId: 'ver-deleted',
            operationId: 'op-unknown',
            operationIndex: 0
        })
        const managerHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(SimulationDetailView, {
                item: foreignNoIdItem,
                versions,
                currentVersionId: 'ver-2',
                currentModelSignature: 'fem1:2:other',
                currentPartCount: 2,
                operations: ops,
                canCreateSimulation: false,
                canComment: true,
                canModerateComments: true,
                currentUserId: 'mgr-1',
                onBack: () => {},
                onApplyOverlay: () => {},
                onRerun: () => {},
                onDelete: () => {},
                onJumpToOperation: () => {},
                onOpenSnapshot: () => {}
            })
        )
        assert.equal(managerHtml.includes('Jump to Step'), false)
        assert.equal(managerHtml.includes('Open Snapshot'), false)
        assert.ok(managerHtml.includes('aria-label="Delete saved simulation"'))

        // Customer cannot delete cloud simulation even if userId matches
        const customerCloudHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(SimulationDetailView, {
                item: crossSnapshotCloud,
                versions,
                currentVersionId: 'ver-2',
                currentModelSignature: 'fem1:2:current',
                currentPartCount: 2,
                operations: ops,
                canCreateSimulation: false,
                canComment: true,
                canModerateComments: false,
                currentUserId: 'eng-1',
                onBack: () => {},
                onApplyOverlay: () => {},
                onRerun: () => {},
                onDelete: () => {}
            })
        )
        assert.equal(customerCloudHtml.includes('aria-label="Delete saved simulation"'), false)

        // Draft can ALWAYS be deleted regardless of role
        const draftItem = makeSimulationItem({
            id: 'draft-1',
            source: 'draft',
            simulationId: undefined,
            draftId: 'draft-1',
            userId: undefined
        })
        const draftHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(SimulationDetailView, {
                item: draftItem,
                versions,
                currentVersionId: 'ver-2',
                currentModelSignature: 'fem1:2:current',
                currentPartCount: 2,
                canCreateSimulation: false,
                canComment: false,
                canModerateComments: false,
                currentUserId: undefined,
                onBack: () => {},
                onApplyOverlay: () => {},
                onRerun: () => {},
                onDelete: () => {}
            })
        )
        assert.ok(draftHtml.includes('aria-label="Delete saved simulation"'))
        assert.ok(draftHtml.includes('Local Draft'))
    } finally {
        CacheAPI.getUser = origGetUser
        CacheAPI.getMembers = origGetMembers
    }
})

test('SimulationCommentsThread SSR renders draft notice, CacheAPI comments, RBAC composer/actions, attach buttons & ref chips', () => {
    const ops = makeOps()

    const draftNoticeHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SimulationCommentsThread, {
            productId: 'prod-1',
            isDraft: true,
            canComment: true,
            currentUserId: 'eng-1'
        })
    )
    assert.ok(draftNoticeHtml.includes('Save a version snapshot to sync it to the cloud and discuss with your team.'))
    assert.equal(draftNoticeHtml.includes('fem-comments-composer'), false)
    assert.equal(draftNoticeHtml.includes('fem-comments-list'), false)

    const origGetSimComments = CacheAPI.getSimulationComments
    const origGetMembers = CacheAPI.getMembers
    const origGetUser = CacheAPI.getUser

    try {
        const usersById: Record<string, UserRead> = {
            'eng-1': makeUser({ userId: 'eng-1', name: 'Alice Engineer' }),
            'eng-2': makeUser({ userId: 'eng-2', name: 'Bob Builder', email: 'bob@example.com' })
        }
        const members: MemberRead[] = [
            makeMember({ memberId: 'm1', userId: 'eng-1', role: 'engineer' }),
            makeMember({ memberId: 'm2', userId: 'eng-2', role: 'engineer' }),
            makeMember({ memberId: 'm3', userId: 'mgr-1', role: 'manager' })
        ]
        const comments: SimulationCommentRead[] = [
            {
                commentId: 'c-1',
                productId: 'prod-1',
                simulationId: 'sim-1',
                userId: 'eng-1',
                text: 'Needs extra pillar under overhang',
                referencedPartId: 'part-1',
                referencedOperationId: 'op-2',
                created: 1700000000000,
                updated: 1700000005000,
                deleted: 0
            },
            {
                commentId: 'c-2',
                productId: 'prod-1',
                simulationId: 'sim-1',
                userId: 'eng-2',
                text: 'Confirmed on heavy planet load',
                referencedPartId: 'part-unmapped',
                referencedOperationId: 'op-missing-999',
                created: 1700001000000,
                updated: 1700001000000,
                deleted: 0
            }
        ]

        CacheAPI.getSimulationComments = () => comments
        CacheAPI.getMembers = () => members
        CacheAPI.getUser = (id: string) => usersById[id]

        const partLabels = new Map<string, string>([['part-1', '2×4 Brick #1']])

        // Author (eng-1) with composer + attach buttons + ref chips
        const authorHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(SimulationCommentsThread, {
                productId: 'prod-1',
                simulationId: 'sim-1',
                isDraft: false,
                canComment: true,
                canModerateComments: false,
                currentUserId: 'eng-1',
                selectedPartIds: ['part-1'],
                partLabels,
                operations: ops,
                effectiveOperationIndex: 0,
                onSelectPartById: () => {},
                onJumpToOperation: () => {}
            })
        )

        assert.ok(authorHtml.includes('<span class="fem-comments-count">2</span>'))
        assert.ok(authorHtml.includes('Alice Engineer'))
        assert.ok(authorHtml.includes('Bob Builder'))
        assert.ok(authorHtml.includes(' · edited'))
        assert.ok(authorHtml.includes('fem-comments-composer'))
        assert.ok(authorHtml.includes('+ Pin selected brick'))
        assert.ok(authorHtml.includes('+ Link current step'))
        assert.ok(authorHtml.includes('class="fem-comments-ref-chip is-part"'))
        assert.ok(authorHtml.includes('<span>2×4 Brick #1</span>'))
        assert.ok(authorHtml.includes('<span>part-unmapped</span>'))
        assert.ok(authorHtml.includes('class="fem-comments-ref-chip is-step"'))
        assert.ok(authorHtml.includes('<span>Step 2: Moved brick</span>'))
        assert.ok(authorHtml.includes('<span>Step op-missi</span>'))
        assert.equal(authorHtml.match(/aria-label="Edit comment"/g)?.length ?? 0, 1)
        assert.equal(authorHtml.match(/aria-label="Delete comment"/g)?.length ?? 0, 1)

        // Manager can delete all comments, cannot edit other users' comments
        const managerHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(SimulationCommentsThread, {
                productId: 'prod-1',
                simulationId: 'sim-1',
                isDraft: false,
                canComment: true,
                canModerateComments: true,
                currentUserId: 'mgr-1',
                partLabels,
                operations: ops
            })
        )
        assert.equal(managerHtml.match(/aria-label="Edit comment"/g)?.length ?? 0, 0)
        assert.equal(managerHtml.match(/aria-label="Delete comment"/g)?.length ?? 0, 2)
        assert.equal(managerHtml.includes('+ Pin selected brick'), false)
        assert.equal(managerHtml.includes('+ Link current step'), false)

        // Second engineer sees 0 edit/delete actions on others' comments
        const otherEngHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(SimulationCommentsThread, {
                productId: 'prod-1',
                simulationId: 'sim-1',
                isDraft: false,
                canComment: true,
                canModerateComments: false,
                currentUserId: 'eng-3',
                partLabels,
                operations: ops
            })
        )
        assert.equal(otherEngHtml.match(/aria-label="Edit comment"/g)?.length ?? 0, 0)
        assert.equal(otherEngHtml.match(/aria-label="Delete comment"/g)?.length ?? 0, 0)

        // Read-only viewer sees readonly note and 0 actions even if matching userId
        const readOnlyHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(SimulationCommentsThread, {
                productId: 'prod-1',
                simulationId: 'sim-1',
                isDraft: false,
                canComment: false,
                canModerateComments: false,
                currentUserId: 'eng-1',
                partLabels,
                operations: ops
            })
        )
        assert.ok(readOnlyHtml.includes('View-only access: only team members and customers can post comments.'))
        assert.equal(readOnlyHtml.includes('fem-comments-composer'), false)
        assert.equal(readOnlyHtml.match(/aria-label="Edit comment"/g)?.length ?? 0, 0)
        assert.equal(readOnlyHtml.match(/aria-label="Delete comment"/g)?.length ?? 0, 0)
    } finally {
        CacheAPI.getSimulationComments = origGetSimComments
        CacheAPI.getMembers = origGetMembers
        CacheAPI.getUser = origGetUser
    }
})

test('ProductVersionEditor and ProductVersionEditorWithUvr wire EditorSlotBridge, useModelSimulations, highlightedPaths, and leaveGuard', () => {
    const editorTsx = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionEditor.tsx')
    const editorUvrTsx = resolveFrontendSrcFile('scripts', 'components', 'uvr', 'ProductVersionEditorWithUvr.tsx')

    const bridgeProps = [
        'versions?:',
        'operations?:',
        'effectiveOperationIndex?:',
        'hasUnsavedChanges?:',
        'canCreateSimulation?:',
        'canComment?:',
        'canModerateComments?:',
        'currentUserId?:',
        'onSelectOperation?:',
        'onOpenSnapshot?:'
    ]
    for (const prop of bridgeProps) {
        assert.ok(editorTsx.includes(prop), `EditorSlotBridge missing ${prop}`)
    }

    assert.ok(editorTsx.includes('export interface EditorModelState'))
    assert.ok(editorTsx.includes('canModerateComments = Boolean('))
    assert.ok(editorTsx.includes('canComment = Boolean('))
    assert.match(editorTsx, /const handleOpenSnapshot = React\.useCallback\([\s\S]*leaveGuardRef\.current\(\(\) =>/)
    assert.ok(editorTsx.includes('useModelSimulations(editorState.productId, editorState.versionId'))
    assert.ok(editorTsx.includes('buildFemEditorSlotBundle(bridge, femSimulation, modelSimulations)'))
    assert.ok(editorTsx.includes('highlightedPaths: femBundle.highlightedPaths'))

    assert.ok(editorUvrTsx.includes("import { useModelSimulations } from '../../hooks/useModelSimulations'"))
    assert.ok(editorUvrTsx.includes('EditorModelState'))
    assert.ok(editorUvrTsx.includes('useModelSimulations(editorState.productId, editorState.versionId'))
    assert.ok(editorUvrTsx.includes('buildFemEditorSlotBundle(bridge, femSimulation, modelSimulations)'))
    assert.ok(editorUvrTsx.includes('femBundle.highlightedPaths'))
    assert.equal(editorUvrTsx.includes('extraToolbarActions'), false)
    assert.equal(editorUvrTsx.includes('uvr-toolbar-switch'), false)
    assert.equal(editorUvrTsx.includes('Show All'), false)
})

test('HistoryTreeDrawer resolveOperationSimulationsMap and SSR render operation traffic-light badges with cross-snapshot guard', () => {
    const ops = makeOps()
    const versions = [
        makeVersion('ver-1', 0, 1, 0, 1700000000000),
        makeVersion('ver-2', 0, 2, 0, 1700002000000)
    ]

    // op-1 has 2 runs (older red, newer green -> green/Pass wins with count ×2)
    // op-2 has 1 cross-snapshot run matched by operationId -> Close
    // foreign run with unknown operationId on ver-2 must NOT match op index 0 when viewing ver-1
    // local same-snapshot run with unknown operationId on ver-1 DOES fall back to operationIndex 1 (wait: use op-2 only via fallback on a 3rd op or test both!)
    const olderRed = makeSimulationItem({
        id: 'sim-old-red',
        versionId: 'ver-1',
        operationId: 'op-1',
        operationIndex: 0,
        verdictLevel: 'red',
        title: 'Early fail',
        created: 1700000500000
    })
    const newerGreen = makeSimulationItem({
        id: 'sim-new-green',
        versionId: 'ver-1',
        operationId: 'op-1',
        operationIndex: 0,
        verdictLevel: 'green',
        title: 'Fixed pass',
        created: 1700002500000
    })
    const crossSnapshotById = makeSimulationItem({
        id: 'sim-cross-op2',
        versionId: 'ver-2',
        operationId: 'op-2',
        operationIndex: 99,
        verdictLevel: 'yellow',
        title: 'Cross-snapshot step 2',
        created: 1700001500000
    })
    const foreignSnapshotOrphan = makeSimulationItem({
        id: 'sim-foreign-orphan',
        versionId: 'ver-2',
        operationId: 'op-deleted',
        operationIndex: 0,
        verdictLevel: 'red',
        title: 'Foreign snapshot orphan',
        created: 1700009000000
    })

    const mapForVer1 = resolveOperationSimulationsMap(
        ops,
        [olderRed, newerGreen, crossSnapshotById, foreignSnapshotOrphan],
        'ver-1'
    )
    assert.equal(mapForVer1.size, 2)
    assert.deepEqual(mapForVer1.get(0)?.map(s => s.id), ['sim-new-green', 'sim-old-red'])
    assert.deepEqual(mapForVer1.get(1)?.map(s => s.id), ['sim-cross-op2'])

    // Same-snapshot fallback by operationIndex matches when viewing ver-2
    const mapForVer2 = resolveOperationSimulationsMap(
        ops,
        [foreignSnapshotOrphan],
        'ver-2'
    )
    assert.deepEqual(mapForVer2.get(0)?.map(s => s.id), ['sim-foreign-orphan'])

    // Unsaved ('new' -> null) snapshot fallback and omitted currentVersionId guard
    const unsavedNoIdSim = makeSimulationItem({
        id: 'sim-unsaved',
        versionId: null,
        operationId: null,
        operationIndex: 1,
        verdictLevel: 'red',
        title: 'Unsaved local step 2'
    })
    const mapForNew = resolveOperationSimulationsMap(ops, [unsavedNoIdSim, foreignSnapshotOrphan], 'new')
    assert.deepEqual(mapForNew.get(1)?.map(s => s.id), ['sim-unsaved'])
    assert.equal(mapForNew.has(0), false)

    const mapNoVersionArg = resolveOperationSimulationsMap(ops, [unsavedNoIdSim, foreignSnapshotOrphan])
    assert.deepEqual(mapNoVersionArg.get(1)?.map(s => s.id), ['sim-unsaved'])
    assert.equal(mapNoVersionArg.has(0), false)

    assert.equal(formatSimulationVerdictLabel('green'), 'Pass')
    assert.equal(formatSimulationVerdictLabel('yellow'), 'Close')
    assert.equal(formatSimulationVerdictLabel('red'), 'Issue')

    const drawerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(HistoryTreeDrawer, {
            isOpen: true,
            docked: true,
            activeTab: 'history',
            onTabChange: () => {},
            operations: ops,
            effectiveOperationIndex: 0,
            thumbnails: {},
            thumbnailsGenerating: false,
            versions,
            versionColors: {},
            onSelectOperation: () => {},
            graphModel: undefined,
            selectedGraphPaths: [],
            onSelectGraphObject: () => {},
            simulations: [olderRed, newerGreen, crossSnapshotById, foreignSnapshotOrphan],
            currentVersionId: 'ver-1',
            onSelectSimulation: () => {}
        })
    )
    assert.ok(drawerHtml.includes('class="editor-op-sim-badge level-green"'))
    assert.ok(drawerHtml.includes('class="editor-op-sim-dot level-green"'))
    assert.ok(drawerHtml.includes('<span class="editor-op-sim-label">Pass</span>'))
    assert.ok(drawerHtml.includes('<span class="editor-op-sim-count">×2</span>'))
    assert.ok(drawerHtml.includes('class="editor-op-sim-badge level-yellow"'))
    assert.ok(drawerHtml.includes('<span class="editor-op-sim-label">Close</span>'))
    assert.equal(drawerHtml.includes('Foreign snapshot orphan'), false)
    assert.equal(drawerHtml.includes('×1'), false)
    assert.ok(drawerHtml.includes('v0.2.0'))
    assert.ok(drawerHtml.includes('v0.1.0'))
    assert.ok(drawerHtml.indexOf('v0.2.0') < drawerHtml.indexOf('v0.1.0'))
    assert.ok(drawerHtml.includes('Added brick: 2×4 Brick'))
    assert.ok(drawerHtml.includes('aria-current="step"'))
    assert.ok(drawerHtml.includes('history-op-status is-current">Current</span>'))
    assert.ok(drawerHtml.includes('history-op-status is-undone">Undone</span>'))
    assert.ok(drawerHtml.includes('is-future'))
    assert.equal(drawerHtml.includes('Snapshot vver-'), false)
    assert.ok(drawerHtml.includes('id="editor-inspector-tab-history"'))
    assert.ok(drawerHtml.includes('id="editor-inspector-tab-tree"'))
    assert.equal(drawerHtml.includes('sig-tab-badge'), false)
})

test('HistoryTreeDrawer SSR renders versioned groups, plain part names, author names, timestamps, and collapsed older snapshots', () => {
    const ops = [
        ...makeOps(),
        new InsertOperation(
            'op-3',
            'eng-1',
            'new',
            1700003000000,
            ['part-3'],
            ['3020.dat'],
            ['14'],
            [new Vector3(0, 0, 0)],
            [new Euler(0, 0, 0)]
        )
    ]
    const versions = [
        makeVersion('ver-0', 0, 0, 1, 1699999000000),
        makeVersion('ver-1', 0, 1, 0, 1700000000000),
        makeVersion('ver-2', 0, 2, 0, 1700002000000)
    ]
    const opsWithOlder = [
        new InsertOperation(
            'op-0',
            'eng-1',
            'ver-0',
            1699999100000,
            ['part-0'],
            ['3003.dat'],
            ['1'],
            [new Vector3(0, 0, 0)],
            [new Euler(0, 0, 0)]
        ),
        ...ops
    ]
    const partNameIndex = new Map<string, string>([
        ['part-1', '3001.dat'],
        ['part-2', '3004.dat']
    ])

    const origGetUser = CacheAPI.getUser
    const origGetMembers = CacheAPI.getMembers
    try {
        CacheAPI.getUser = (id: string) => (
            id === 'eng-1' ? makeUser({ userId: 'eng-1', name: 'Alice Engineer' }) : undefined
        )
        CacheAPI.getMembers = () => [makeMember({ userId: 'eng-1', role: 'engineer' })]

        const html = ReactDOMServer.renderToStaticMarkup(
            React.createElement(HistoryTreeDrawer, {
                isOpen: true,
                docked: true,
                activeTab: 'history',
                onTabChange: () => {},
                operations: opsWithOlder,
                effectiveOperationIndex: 3,
                thumbnails: {},
                thumbnailsGenerating: false,
                versions,
                versionColors: { 'ver-0': 120, 'ver-1': 240, 'ver-2': 20 },
                onSelectOperation: () => {},
                graphModel: undefined,
                selectedGraphPaths: [],
                onSelectGraphObject: () => {},
                productId: 'prod-1',
                partNameIndex
            })
        )

        // Newest-first groups: Draft + v0.2.0 expanded by default; older v0.1.0 & v0.0.1 collapsed
        assert.ok(html.includes('Draft'))
        assert.ok(html.includes('Unsaved steps'))
        assert.ok(html.includes('v0.2.0'))
        assert.ok(html.includes('v0.1.0'))
        assert.ok(html.includes('v0.0.1'))
        assert.ok(html.indexOf('Draft') < html.indexOf('v0.2.0'))
        assert.ok(html.indexOf('v0.2.0') < html.indexOf('v0.1.0'))
        assert.ok(html.includes('aria-expanded="true"'))
        assert.ok(html.includes('aria-expanded="false"'))

        // Plain labels, author names, step numbers, and timestamps rendered cleanly without delta detail row
        assert.ok(html.includes('Added brick: 2×4 Plate'))
        assert.ok(html.includes('Moved brick: 1×2 Brick'))
        assert.ok(html.includes('Alice Engineer'))
        assert.ok(html.includes('class="history-op-time"'))
        assert.ok(html.includes('#4'))
        assert.ok(html.includes('#3'))
        assert.equal(html.includes('#1'), false)
        assert.equal(html.includes('history-op-detail'), false)
        assert.equal(html.includes('Yellow · at (0, 0, 0)'), false)
        assert.equal(html.includes('Shift X +20, Y 0, Z 0'), false)
    } finally {
        CacheAPI.getUser = origGetUser
        CacheAPI.getMembers = origGetMembers
    }
})

test('HistoryTreeDrawer SSR omits delta detail row across insert, move, rotate, color change, and delete steps', () => {
    const ops = [
        new InsertOperation('op-ins', 'eng-1', 'new', 1700000100000, ['part-1'], ['3001.dat'], ['4'], [new Vector3(10, 0, 20)], [new Euler(0, 0, 0)]),
        new MoveOperation('op-mov', 'eng-1', 'new', 1700000200000, ['part-2'], new Vector3(20, 0, -40)),
        new RotateOperation('op-rot', 'eng-1', 'new', 1700000300000, ['part-1'], 'part-1', Math.PI / 2),
        new ColorOperation('op-col', 'eng-1', 'new', 1700000400000, ['part-2'], ['4'], '14'),
        new DeleteOperation('op-del', 'eng-1', 'new', 1700000500000, ['part-3'], ['3020.dat'], ['4'], [new Vector3(0, 0, 0)], [new Euler(0, 0, 0)])
    ]
    const partNameIndex = new Map<string, string>([
        ['part-1', '3001.dat'],
        ['part-2', '3004.dat']
    ])
    const origGetUser = CacheAPI.getUser
    const origGetMembers = CacheAPI.getMembers
    try {
        CacheAPI.getUser = (id: string) => (
            id === 'eng-1' ? makeUser({ userId: 'eng-1', name: 'Alice Engineer' }) : undefined
        )
        CacheAPI.getMembers = () => [makeMember({ userId: 'eng-1', role: 'engineer' })]

        const html = ReactDOMServer.renderToStaticMarkup(
            React.createElement(HistoryTreeDrawer, {
                isOpen: true,
                docked: true,
                activeTab: 'history',
                onTabChange: () => {},
                operations: ops,
                effectiveOperationIndex: 4,
                thumbnails: {},
                thumbnailsGenerating: false,
                versions: [],
                versionColors: {},
                onSelectOperation: () => {},
                graphModel: undefined,
                selectedGraphPaths: [],
                onSelectGraphObject: () => {},
                productId: 'prod-1',
                partNameIndex
            })
        )

        assert.ok(html.includes('Added brick: 2×4 Brick'))
        assert.ok(html.includes('Moved brick: 1×2 Brick'))
        assert.ok(html.includes('Turned brick: 2×4 Brick'))
        assert.ok(html.includes('Changed color: 1×2 Brick'))
        assert.ok(html.includes('Removed brick: 2×4 Plate'))
        assert.ok(html.includes('class="history-op-author"'))
        assert.ok(html.includes('Alice Engineer'))
        assert.ok(html.includes('class="history-op-time"'))
        assert.equal(html.includes('history-op-detail'), false)
        assert.equal(html.includes('Red · at (10, 0, 20)'), false)
        assert.equal(html.includes('Shift X +20, Y 0, Z -40'), false)
        assert.equal(html.includes('Turned +90°'), false)
        assert.equal(html.includes('Red → Yellow'), false)
        assert.equal(html.includes('Removed from build'), false)
    } finally {
        CacheAPI.getUser = origGetUser
        CacheAPI.getMembers = origGetMembers
    }
})

test('HistoryTreeDrawer SSR renders Steps, Parts, and Variants tabs without count badges', () => {
    const ops = makeOps()
    const versions = [
        makeVersion('ver-1', 0, 1, 0, 1700000000000),
        makeVersion('ver-2', 0, 2, 0, 1700002000000)
    ]

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(HistoryTreeDrawer, {
            isOpen: true,
            docked: true,
            activeTab: 'history',
            onTabChange: () => {},
            operations: ops,
            effectiveOperationIndex: 1,
            thumbnails: {},
            thumbnailsGenerating: false,
            versions,
            versionColors: {},
            onSelectOperation: () => {},
            graphModel: undefined,
            selectedGraphPaths: [],
            onSelectGraphObject: () => {},
            extraTabs: [
                {
                    id: 'variants',
                    label: 'Variants',
                    icon: React.createElement('span', { className: 'variants-stub-icon' }, 'V'),
                    render: () => React.createElement('div', null, 'Variants panel')
                }
            ]
        })
    )

    assert.ok(html.includes('id="editor-inspector-tab-history"'))
    assert.ok(html.includes('<span class="sig-tab-label">Steps</span>'))
    assert.ok(html.includes('id="editor-inspector-tab-tree"'))
    assert.ok(html.includes('<span class="sig-tab-label">Parts</span>'))
    assert.ok(html.includes('id="editor-inspector-tab-variants"'))
    assert.ok(html.includes('<span class="sig-tab-label">Variants</span>'))
    assert.equal(html.includes('sig-tab-badge'), false)
})

test('SimulationPanel requestedSimulation SSR opens directly in History Detail View', () => {
    const ops = makeOps()
    const savedItems = [
        makeSimulationItem({ id: 'sim-1', title: 'First Run', headline: 'All good' }),
        makeSimulationItem({
            id: 'sim-2',
            title: 'Target Step Run',
            headline: 'Yellow stress at overhang',
            verdictLevel: 'yellow'
        })
    ]

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SimulationPanel, {
            simulation: makeFemSimulationStub({ status: 'idle', result: null, feedback: null }),
            selectedObjects: [],
            productId: 'prod-1',
            versionId: 'ver-1',
            operations: ops,
            effectiveOperationIndex: 1,
            modelSimulations: makeModelSimulationsStub({ simulations: savedItems }),
            requestedSimulation: { simulationId: 'sim-2', nonce: 1 }
        })
    )

    assert.ok(html.includes('Target Step Run'))
    assert.ok(html.includes('Yellow stress at overhang'))
    assert.ok(html.includes('fem-detail-view'))
    assert.ok(html.includes('fem-detail-back-btn'))
})

test('Draft auto-commit, HistoryTreeDrawer navigation, requestedSimulation guards, and CSS token contracts hold', () => {
    const editorTsx = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionEditor.tsx')
    const editorUvrTsx = resolveFrontendSrcFile('scripts', 'components', 'uvr', 'ProductVersionEditorWithUvr.tsx')
    const simPanelTsx = resolveFrontendSrcFile('scripts', 'components', 'editor', 'SimulationPanel.tsx')
    const historyDrawerTsx = resolveFrontendSrcFile('scripts', 'components', 'editor', 'HistoryTreeDrawer.tsx')
    const editorCss = resolveFrontendSrcFile('styles', 'views', 'ProductVersionEditor.css')

    // Teil 1: Draft auto-commit on version save
    assert.ok(editorTsx.includes('simulations?: SimulationListItem[]'))
    assert.ok(editorTsx.includes('onSelectSimulation?: (item: SimulationListItem) => void'))
    assert.ok(editorTsx.includes('onVersionSaved?: (version: VersionRead) => Promise<void> | void'))
    assert.match(editorTsx, /VersionClient\.addVersion\([\s\S]*await slotBundleRef\.current\?\.onVersionSaved\?\.\(newVers\)/)
    assert.ok(simPanelTsx.includes('modelSimulations.commitDraftsToVersion(savedVersion.versionId)'))
    assert.ok(editorTsx.includes('onVersionSaved: femBundle.onVersionSaved'))
    assert.ok(editorUvrTsx.includes('await femBundle.onVersionSaved?.(version)'))
    assert.ok(editorTsx.includes('simulations: femBundle.simulations'))
    assert.ok(editorUvrTsx.includes('simulations: femBundle.simulations'))
    assert.ok(editorTsx.includes('extraPaletteTabs: femBundle.extraPaletteTabs'))
    assert.ok(editorUvrTsx.includes('extraPaletteTabs: femBundle.extraPaletteTabs'))
    assert.equal(editorUvrTsx.includes('femBundle.extraHistoryTabs'), false)

    // Teil 2: HistoryTreeDrawer badge + ProductVersionEditorCore requestedSimulation + SimulationPanel guards
    assert.ok(editorTsx.includes('requestedSimulation?: { simulationId: string; nonce: number } | null'))
    assert.ok(editorTsx.includes('handleSelectSimulationFromDrawer'))
    assert.ok(editorTsx.includes('openPaletteTab(FEM_SIMULATION_TAB_ID)'))
    assert.equal(editorTsx.includes('openInspectorTab(FEM_SIMULATION_TAB_ID)'), false)
    assert.ok(editorTsx.includes('currentVersionId={versionId}'))
    assert.ok(editorTsx.includes('simulations={slotBundle?.simulations}'))
    assert.ok(editorTsx.includes('onSelectSimulation={handleSelectSimulationFromDrawer}'))
    assert.ok(simPanelTsx.includes('requestedSimulation={bridge.requestedSimulation}'))
    assert.ok(simPanelTsx.includes('prevProductIdRef'))
    assert.ok(simPanelTsx.includes('lastHandledRequestNonceRef'))
    assert.ok(simPanelTsx.includes('const clearSimulationErrors = modelSimulations?.clearErrors'))
    assert.ok(historyDrawerTsx.includes('if (event.target !== event.currentTarget)'))
    assert.equal(historyDrawerTsx.includes('history-op-detail'), false)
    assert.match(
        historyDrawerTsx,
        /id:\s*'history',\s*[\r\n]+\s*label:\s*'Steps',\s*[\r\n]+\s*icon:\s*<HistoryIcon\/>\s*[\r\n]+\s*\}/
    )
    assert.match(
        historyDrawerTsx,
        /id:\s*'tree',\s*[\r\n]+\s*label:\s*'Parts',\s*[\r\n]+\s*icon:\s*<TreeIcon\/>\s*[\r\n]+\s*\}/
    )
    assert.equal(historyDrawerTsx.includes('badge: visibleCount'), false)

    // CSS tokens & no disallowed calc(... - 3px)
    assert.ok(editorCss.includes('.editor-op-sim-badge'))
    assert.ok(editorCss.includes('.editor-op-sim-dot'))
    assert.ok(editorCss.includes('.editor-op-sim-count'))
    assert.ok(editorCss.includes('.history-version-header'))
    assert.ok(editorCss.includes('.history-op-thumb-box'))
    assert.ok(editorCss.includes('.is-future'))
    assert.equal(editorCss.includes('.history-op-detail'), false)
    assert.equal(editorCss.includes('column-reverse'), false)
    assert.equal(editorCss.includes('minmax(7.5rem, 1fr)'), false)
    assert.equal(editorCss.includes('- 3px'), false)

    // Editor passes productId & memoized partNameIndex to HistoryTreeDrawer
    assert.ok(editorTsx.includes('productId={productId}'))
    assert.ok(editorTsx.includes('partNameIndex={partNameIndex}'))
    assert.ok(editorTsx.includes('collectScenePartNameIndex(graphModel, buildPartNameIndex(operations))'))
})
