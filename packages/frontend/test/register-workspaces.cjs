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
    TokenClient: makeMethodProxy({
        refreshToken: () => Promise.resolve({ jwt: '' })
    }),
    UserClient: makeMethodProxy({
        findUsers: () => Promise.resolve([]),
        getUser: () => Promise.resolve(undefined)
    }),
    VersionClient: makeMethodProxy()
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
    if (ASSET_PATH_RE.test(request)) {
        return registerVirtualModule(`\0caddrive-asset:${request}`, request)
    }
    return originalResolveFilename.call(this, request, parent, isMain, options)
}
