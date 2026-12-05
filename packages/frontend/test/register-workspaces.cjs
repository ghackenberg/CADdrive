'use strict'

const Module = require('node:module')
const path = require('node:path')

const WORKSPACE_MAP = {
    'productboard-common': path.resolve(__dirname, '../bin-test/common/src/main.js'),
    'productboard-fem': path.resolve(__dirname, '../bin-test/fem/src/main.js'),
    'productboard-ldraw': path.resolve(__dirname, '../bin-test/ldraw/src/main.js')
}

function makeMethodProxy(overrides = {}) {
    return new Proxy(overrides, {
        get(target, prop) {
            if (Object.prototype.hasOwnProperty.call(target, prop)) {
                return target[prop]
            }
            if (typeof prop === 'symbol') {
                return undefined
            }
            return () => Promise.resolve(undefined)
        }
    })
}

function toFiniteNumber(value, fallback = 0) {
    const n = Number(value)
    return Number.isFinite(n) ? n : fallback
}

function toFiniteNumberArray(values) {
    if (!values || typeof values.length !== 'number') {
        return []
    }
    const out = new Array(values.length)
    for (let i = 0; i < values.length; i++) {
        out[i] = toFiniteNumber(values[i])
    }
    return out
}

function toUint32NumberArray(values) {
    if (!values || typeof values.length !== 'number') {
        return []
    }
    const out = new Array(values.length)
    for (let i = 0; i < values.length; i++) {
        const n = Number(values[i])
        out[i] = Number.isFinite(n) && n >= 0 ? (Math.trunc(n) >>> 0) : 0
    }
    return out
}

function asArrayLike(raw) {
    if (Array.isArray(raw)) {
        return raw
    }
    if (ArrayBuffer.isView(raw) && !(raw instanceof DataView)) {
        return raw
    }
    return null
}

function cloneSummary(raw) {
    const src = raw && typeof raw === 'object' ? raw : {}
    return {
        partCount: Number(src.partCount) || 0,
        nodeCount: Number(src.nodeCount) || 0,
        condensedNodeCount: Number(src.condensedNodeCount) || 0,
        elementCount: Number(src.elementCount) || 0,
        dofCount: Number(src.dofCount) || 0,
        studConnectionCount: Number(src.studConnectionCount) || 0,
        overloadedStudCount: Number(src.overloadedStudCount) || 0,
        overloadedPartCount: Number(src.overloadedPartCount) || 0,
        overloadedPartIds: Array.isArray(src.overloadedPartIds) ? src.overloadedPartIds.map(String) : [],
        disconnectedPartIds: Array.isArray(src.disconnectedPartIds) ? src.disconnectedPartIds.map(String) : [],
        fixedPartIds: Array.isArray(src.fixedPartIds) ? src.fixedPartIds.map(String) : [],
        maxDisplacementMm: toFiniteNumber(src.maxDisplacementMm),
        maxDisplacementZMinMm: toFiniteNumber(src.maxDisplacementZMinMm),
        maxDisplacementZMaxMm: toFiniteNumber(src.maxDisplacementZMaxMm),
        maxVonMisesMpa: toFiniteNumber(src.maxVonMisesMpa),
        maxStudForceN: toFiniteNumber(src.maxStudForceN),
        maxStudForceZMinN: toFiniteNumber(src.maxStudForceZMinN),
        maxStudForceZMaxN: toFiniteNumber(src.maxStudForceZMaxN),
        overloaded: Boolean(src.overloaded),
        converged: Boolean(src.converged),
        iterations: Number(src.iterations) || 0,
        residualRatio: toFiniteNumber(src.residualRatio),
        totalAppliedForceN: Array.isArray(src.totalAppliedForceN)
            ? [toFiniteNumber(src.totalAppliedForceN[0]), toFiniteNumber(src.totalAppliedForceN[1]), toFiniteNumber(src.totalAppliedForceN[2])]
            : [0, 0, 0],
        totalSupportReactionN: Array.isArray(src.totalSupportReactionN)
            ? [toFiniteNumber(src.totalSupportReactionN[0]), toFiniteNumber(src.totalSupportReactionN[1]), toFiniteNumber(src.totalSupportReactionN[2])]
            : [0, 0, 0],
        equilibriumErrorN: toFiniteNumber(src.equilibriumErrorN),
        partSummaries: Array.isArray(src.partSummaries) ? src.partSummaries.map(p => ({ ...p })) : []
    }
}

const CLIENT_STUB = {
    AttachmentClient: makeMethodProxy({
        getAttachmentUrl: () => Promise.resolve('')
    }),
    AuthSession: makeMethodProxy({
        signOut: () => Promise.resolve()
    }),
    CacheAPI: makeMethodProxy({
        getUser: () => undefined,
        getUsers: () => undefined,
        getProduct: () => undefined,
        getProducts: () => undefined,
        getMember: () => undefined,
        getMembers: () => undefined,
        getIssue: () => undefined,
        getIssues: () => undefined,
        getMilestone: () => undefined,
        getMilestones: () => undefined,
        getVersion: () => undefined,
        getVersions: () => undefined,
        getComment: () => undefined,
        getComments: () => undefined,
        getSimulation: () => undefined,
        getSimulations: () => [],
        subscribeSimulation: () => () => undefined,
        subscribeSimulations: () => () => undefined,
        putSimulation: () => undefined,
        getSimulationComment: () => undefined,
        getSimulationComments: () => [],
        subscribeSimulationComment: () => () => undefined,
        subscribeSimulationComments: () => () => undefined,
        putSimulationComment: () => undefined,
        loadFile: () => Promise.resolve(new ArrayBuffer(0)),
        clearFile: () => undefined
    }),
    CommentClient: makeMethodProxy(),
    FileClient: makeMethodProxy(),
    IssueClient: makeMethodProxy(),
    MemberClient: makeMethodProxy(),
    MilestoneClient: makeMethodProxy(),
    MqttAPI: makeMethodProxy({
        subscribe: () => () => undefined,
        unsubscribe: () => undefined
    }),
    ProductClient: makeMethodProxy(),
    SimulationClient: makeMethodProxy(),
    TokenClient: makeMethodProxy({
        refreshToken: () => Promise.resolve({ jwt: '' })
    }),
    UserClient: makeMethodProxy({
        findUsers: () => Promise.resolve([]),
        getUser: () => Promise.resolve(undefined)
    }),
    VersionClient: makeMethodProxy(),
    ensureFirebase: () => Promise.resolve(),
    ensureLDrawIndex: () => Promise.resolve(),
    getFirebaseRuntimeSync: () => undefined,
    hasLDrawIndexLoaded: () => false,
    resolveLDrawPartUrl: url => Promise.resolve(url),
    resolveLDrawPartUrlSync: url => url,
    serializeSimulationArtifact: artifact => {
        const status = artifact && artifact.status === 'cancelled' ? 'cancelled' : 'completed'
        const surface = (artifact && artifact.surface) || {}
        const fields = (artifact && artifact.fields) || {}
        return {
            schemaVersion: 1,
            status,
            cancelled: Boolean(artifact && artifact.cancelled),
            summary: cloneSummary(artifact && artifact.summary),
            surface: {
                coordinateSpace: 'fem-mm',
                positions: toFiniteNumberArray(surface.positions),
                displacements: toFiniteNumberArray(surface.displacements),
                stressValues: toFiniteNumberArray(surface.stressValues),
                vonMisesMpa: toFiniteNumberArray(surface.vonMisesMpa),
                indices: toUint32NumberArray(surface.indices),
                quads: toUint32NumberArray(surface.quads),
                studMarkers: toFiniteNumberArray(surface.studMarkers),
                vertexPartIndices: toUint32NumberArray(surface.vertexPartIndices),
                vertexGlobalNodeIds: toUint32NumberArray(surface.vertexGlobalNodeIds)
            },
            fields: {
                displacements: toFiniteNumberArray(fields.displacements),
                vonMisesNodeMpa: toFiniteNumberArray(fields.vonMisesNodeMpa),
                nodalReactions: toFiniteNumberArray(fields.nodalReactions),
                studForces: Array.isArray(fields.studForces) ? fields.studForces.map(sf => ({ ...sf })) : []
            }
        }
    },
    deserializeSimulationArtifact: payload => {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
            throw new Error('Invalid simulation artifact payload')
        }
        const surface = payload.surface && typeof payload.surface === 'object' ? payload.surface : {}
        const fields = payload.fields && typeof payload.fields === 'object' ? payload.fields : {}
        const status = payload.status === 'cancelled' ? 'cancelled' : 'completed'
        const cancelled = typeof payload.cancelled === 'boolean' ? payload.cancelled : status === 'cancelled'
        return {
            status,
            cancelled,
            summary: cloneSummary(payload.summary),
            surface: {
                coordinateSpace: 'fem-mm',
                positions: new Float32Array(toFiniteNumberArray(asArrayLike(surface.positions))),
                displacements: new Float32Array(toFiniteNumberArray(asArrayLike(surface.displacements))),
                stressValues: new Float32Array(toFiniteNumberArray(asArrayLike(surface.stressValues))),
                vonMisesMpa: new Float32Array(toFiniteNumberArray(asArrayLike(surface.vonMisesMpa))),
                indices: new Uint32Array(toUint32NumberArray(asArrayLike(surface.indices))),
                quads: new Uint32Array(toUint32NumberArray(asArrayLike(surface.quads))),
                studMarkers: new Float32Array(toFiniteNumberArray(asArrayLike(surface.studMarkers))),
                vertexPartIndices: new Uint32Array(toUint32NumberArray(asArrayLike(surface.vertexPartIndices))),
                vertexGlobalNodeIds: new Uint32Array(toUint32NumberArray(asArrayLike(surface.vertexGlobalNodeIds)))
            },
            fields: {
                displacements: new Float64Array(toFiniteNumberArray(asArrayLike(fields.displacements))),
                vonMisesNodeMpa: new Float64Array(toFiniteNumberArray(asArrayLike(fields.vonMisesNodeMpa))),
                nodalReactions: new Float64Array(toFiniteNumberArray(asArrayLike(fields.nodalReactions))),
                studForces: Array.isArray(fields.studForces) ? fields.studForces.map(sf => ({ ...sf })) : []
            }
        }
    }
}

const CLIENT_STUB_ID = '\0caddrive-stub:productboard-client'
const ASSET_PATH_RE = /^\/src\/images\/.*\.png$/i

function registerVirtualModule(id, exportsValue) {
    if (!Module._cache[id]) {
        Module._cache[id] = {
            id,
            filename: id,
            loaded: true,
            exports: exportsValue
        }
    }
    return id
}

const originalResolveFilename = Module._resolveFilename
Module._resolveFilename = function resolveWithWorkspaces(request, parent, isMain, options) {
    if (Object.prototype.hasOwnProperty.call(WORKSPACE_MAP, request)) {
        return WORKSPACE_MAP[request]
    }
    if (request === 'productboard-client') {
        return registerVirtualModule(CLIENT_STUB_ID, CLIENT_STUB)
    }
    if (request.startsWith('three/examples/jsm/') && !request.endsWith('.js')) {
        return originalResolveFilename.call(this, `${request}.js`, parent, isMain, options)
    }
    if (ASSET_PATH_RE.test(request)) {
        return registerVirtualModule(`\0caddrive-asset:${request}`, request)
    }
    return originalResolveFilename.call(this, request, parent, isMain, options)
}
