/* eslint-env node */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, normalize } from 'node:path'

import webpack from 'webpack'

const NON_PRUNABLE_RE = /\.(?:d\.tsx?|json)$/i
const NODE_MODULES_RE = /(?:^|[\\/])node_modules(?:[\\/]|$)/i

function isSkippableFile(fileName) {
    return !fileName || NON_PRUNABLE_RE.test(fileName) || NODE_MODULES_RE.test(fileName)
}

function getTsLoaderInstance(compiler, instanceName) {
    try {
        const req = createRequire(join(compiler.context || process.cwd(), 'package.json'))
        const cache = req('ts-loader/dist/instance-cache')
        return cache?.getTSInstanceFromCache?.(compiler, instanceName) || null
    } catch {
        return null
    }
}

function deleteFromInstance(instance, key, fileName) {
    let changed = false
    if (instance.files?.delete(key)) changed = true
    if (instance.otherFiles?.delete(key)) changed = true
    if (instance.filesWithErrors?.delete(key)) changed = true
    if (instance.dependencyGraph?.delete(key)) changed = true
    if (fileName && instance.rootFileNames?.delete(normalize(fileName))) changed = true
    return changed
}

function clearInstanceCaches(instance) {
    instance.version = (instance.version || 0) + 1
    instance.servicesHost?.clearCache?.()
    instance.watchHost?.clearCache?.()
    instance.moduleResolutionCache?.clear?.()
    instance.typeReferenceResolutionCache?.clear?.()
}

function syncErroredFilesFromDisk(instance) {
    if (!instance?.filesWithErrors || instance.filesWithErrors.size === 0) {
        return false
    }
    let changed = false
    for (const [key, entry] of [...instance.filesWithErrors.entries()]) {
        const fileName = entry?.fileName
        if (isSkippableFile(fileName)) continue
        if (!existsSync(fileName)) {
            if (deleteFromInstance(instance, key, fileName)) {
                changed = true
            }
            continue
        }
        try {
            const diskText = readFileSync(fileName, 'utf8')
            const cached = instance.files?.get(key) || instance.otherFiles?.get(key) || entry
            if (cached && cached.text !== diskText) {
                cached.text = diskText
                cached.version = (cached.version || 0) + 1
                cached.modifiedTime = new Date()
                if (!instance.modifiedFiles) {
                    instance.modifiedFiles = new Map()
                }
                instance.modifiedFiles.set(key, true)
                changed = true
            }
        } catch {
            // ignore transient read errors
        }
    }
    return changed
}

function collectActiveFiles(compilation, instance) {
    const active = new Set()
    const mapper = instance.filePathKeyMapper
    if (typeof mapper !== 'function') return active

    for (const mod of compilation.modules || []) {
        if (mod?.resource) {
            active.add(mapper(mod.resource))
        }
        const deps = mod?.buildInfo?.fileDependencies
        if (deps) {
            for (const dep of deps) {
                if (dep) active.add(mapper(dep))
            }
        }
    }
    for (const dep of compilation.fileDependencies || []) {
        if (dep) active.add(mapper(dep))
    }

    // Include transitive type-only dependencies recorded by ts-loader
    const queue = [...active]
    while (queue.length > 0) {
        const currentKey = queue.pop()
        const resolvedList = instance.dependencyGraph?.get(currentKey)
        if (!resolvedList) continue
        for (const dep of resolvedList) {
            const raw = dep?.resolvedFileName || dep?.originalFileName
            if (!raw) continue
            const depKey = mapper(raw)
            if (!active.has(depKey)) {
                active.add(depKey)
                queue.push(depKey)
            }
        }
    }
    return active
}

export class PruneStaleTsLoaderPlugin {
    constructor({ instance, onlyCompileBundledFiles = true } = {}) {
        this.instanceName = instance
        this.onlyCompileBundledFiles = onlyCompileBundledFiles
    }

    apply(compiler) {
        if (!this.instanceName) return

        compiler.hooks.watchRun.tap('PruneStaleTsLoaderPlugin', () => {
            const instance = getTsLoaderInstance(compiler, this.instanceName)
            if (!instance) return

            let changed = false
            if (compiler.removedFiles) {
                for (const removed of compiler.removedFiles) {
                    const key = instance.filePathKeyMapper(removed)
                    if (deleteFromInstance(instance, key, removed)) {
                        changed = true
                    }
                }
            }
            if (syncErroredFilesFromDisk(instance)) {
                changed = true
            }
            if (changed) {
                clearInstanceCaches(instance)
            }
        })

        compiler.hooks.thisCompilation.tap('PruneStaleTsLoaderPlugin', compilation => {
            if (compilation.compiler?.isChild?.()) return

            compilation.hooks.processAssets.tap(
                {
                    name: 'PruneStaleTsLoaderPlugin',
                    stage: webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL - 1
                },
                () => {
                    const instance = getTsLoaderInstance(compiler, this.instanceName)
                    if (!instance) return

                    const activeFiles = collectActiveFiles(compilation, instance)
                    let changed = false

                    const maps = [instance.files, instance.otherFiles, instance.filesWithErrors]
                    for (const map of maps) {
                        if (!map) continue
                        for (const [key, entry] of [...map.entries()]) {
                            const fileName = entry?.fileName
                            if (isSkippableFile(fileName)) continue
                            const missingOnDisk = !existsSync(fileName)
                            const unbundled = this.onlyCompileBundledFiles && activeFiles.size > 0 && !activeFiles.has(key)
                            if (missingOnDisk || unbundled) {
                                if (deleteFromInstance(instance, key, fileName)) {
                                    changed = true
                                }
                            }
                        }
                    }

                    if (syncErroredFilesFromDisk(instance)) {
                        changed = true
                    }

                    if (changed) {
                        clearInstanceCaches(instance)
                    }
                }
            )
        })
    }
}
