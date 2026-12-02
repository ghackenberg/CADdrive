'use strict'

const Module = require('node:module')
const path = require('node:path')

const WORKSPACE_MAP = {
    'productboard-common': path.resolve(__dirname, '../bin-test/common/src/main.js'),
    'productboard-fem': path.resolve(__dirname, '../bin-test/fem/src/main.js'),
    'productboard-ldraw': path.resolve(__dirname, '../bin-test/ldraw/src/main.js')
}

const originalResolveFilename = Module._resolveFilename
Module._resolveFilename = function resolveWithWorkspaces(request, parent, isMain, options) {
    if (Object.prototype.hasOwnProperty.call(WORKSPACE_MAP, request)) {
        return WORKSPACE_MAP[request]
    }
    return originalResolveFilename.call(this, request, parent, isMain, options)
}
