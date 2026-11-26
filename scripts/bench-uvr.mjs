/* eslint-env node */
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'

import { Euler, Vector3 } from 'three'

const req = createRequire(import.meta.url)
const {
    applyOperationsToCustomDocument,
    ColorOperation,
    createFpvDroneUvrDocument,
    createMergePlan,
    createModularAutomationCellUvrDocument,
    customDocumentToLDrawText,
    deriveUvrVariant,
    exportUvrToUvl,
    finalizeMergedOperations,
    InsertOperation,
    MoveOperation,
    parseUvrModel,
    resolveMergeConflict,
    validateUvrSelection
} = req('../packages/ldraw/bin-test/src/main.js')

const ID_ORIENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

function percentile(sorted, p) {
    if (sorted.length === 0) return 0
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
    return sorted[idx]
}

function summarize(samples) {
    const sorted = [...samples].sort((a, b) => a - b)
    const sum = sorted.reduce((acc, v) => acc + v, 0)
    return {
        n: sorted.length,
        meanMs: Number((sum / sorted.length).toFixed(4)),
        medianMs: Number(percentile(sorted, 50).toFixed(4)),
        p95Ms: Number(percentile(sorted, 95).toFixed(4)),
        minMs: Number(sorted[0].toFixed(4)),
        maxMs: Number(sorted[sorted.length - 1].toFixed(4))
    }
}

/**
 * Builds a deterministic 4-level Three-Tier UVR CustomLDrawDocument with exact target submodels N >= 12.
 * Includes _xor groups, _or groups, local REQ/EXCL chains, global ft_cst_* constraints, and pt_* assemblies.
 */
function buildSyntheticUvrDocument(targetSubmodels) {
    const submodels = []
    const rootParts = []
    const makeRef = (id, subName, x = 0, y = 0, z = 0) => ({
        id,
        name: subName,
        color: '16',
        position: { x, y, z },
        orientation: [...ID_ORIENT],
        submodel: subName
    })

    // Exact submodel budget: 2 (core ft_mc + pt_core) + numConfigs + numGlobalCst + feature/part blocks
    const numConfigs = Math.max(2, Math.min(6, Math.floor(targetSubmodels / 8)))
    const numGlobalCst = Math.max(1, Math.min(4, Math.floor(targetSubmodels / 20)))
    const fixedHeaderCount = 2 + numConfigs + numGlobalCst
    const availableForGroups = Math.max(5, targetSubmodels - fixedHeaderCount)

    // Mandatory core (depth 1 -> pt_core)
    submodels.push({
        name: 'pt_core_chassis.ldr',
        parts: [
            { id: 'core-b1', name: '3031.dat', color: '72', position: { x: 0, y: 0, z: 0 }, orientation: [...ID_ORIENT] },
            { id: 'core-b2', name: '3022.dat', color: '71', position: { x: 0, y: -8, z: 0 }, orientation: [...ID_ORIENT] }
        ]
    })
    submodels.push({
        name: 'ft_mc_core_chassis.ldr',
        parts: [makeRef('core-ref', 'pt_core_chassis.ldr')]
    })
    rootParts.push(makeRef('r-core', 'ft_mc_core_chassis.ldr'))

    const selectedDefaults = []
    const concreteIds = []

    let g = 0
    while (submodels.length + fixedHeaderCount - 2 + 6 <= targetSubmodels) {
        const isOrGroup = g % 3 === 1
        const gLogic = isOrGroup ? 'or' : 'xor'
        const gSubName = `ft_ma_${gLogic}_subsystem_${g}.ldr`
        const gParts = []

        const optAId = `ft_c_opt_${g}_a`
        const optBId = `ft_c_opt_${g}_b`
        concreteIds.push(optAId, optBId)

        // Exclude B from a non-OR group (g-2) so OR group g=1 can freely multi-select both children without cross-group EXCL conflict
        const exclTarget = g >= 2 && (g - 1) % 3 !== 1 ? `ft_c_opt_${g - 1}_b` : null
        const optASubName = exclTarget && g % 2 === 0
            ? `${optAId} (EXCL: ${exclTarget}).ldr`
            : `${optAId}.ldr`
        const optBSubName = g > 0
            ? `${optBId} (REQ: ft_c_opt_${g - 1}_a).ldr`
            : `${optBId}.ldr`

        const ptASubName = `pt_mod_${g}_a.ldr`
        const ptBSubName = `pt_mod_${g}_b.ldr`

        submodels.push({
            name: ptASubName,
            parts: [
                { id: `leaf-${g}-a1`, name: '3001.dat', color: '1', position: { x: g * 20, y: -24, z: 0 }, orientation: [...ID_ORIENT] },
                { id: `leaf-${g}-a2`, name: '3023.dat', color: '71', position: { x: g * 20, y: -32, z: 0 }, orientation: [...ID_ORIENT] }
            ]
        })
        submodels.push({
            name: ptBSubName,
            parts: [
                { id: `leaf-${g}-b1`, name: '3004.dat', color: '4', position: { x: g * 20, y: -24, z: 40 }, orientation: [...ID_ORIENT] },
                { id: `leaf-${g}-b2`, name: '4073.dat', color: '14', position: { x: g * 20, y: -32, z: 40 }, orientation: [...ID_ORIENT] }
            ]
        })
        submodels.push({
            name: optASubName,
            parts: [makeRef(`ref-${g}-a`, ptASubName)]
        })
        submodels.push({
            name: optBSubName,
            parts: [makeRef(`ref-${g}-b`, ptBSubName)]
        })

        gParts.push(makeRef(`f-${g}-a`, optASubName))
        gParts.push(makeRef(`f-${g}-b`, optBSubName))
        submodels.push({ name: gSubName, parts: gParts })

        if (g % 2 === 1 && submodels.length + fixedHeaderCount - 2 + 1 <= targetSubmodels) {
            const wrapperName = `ft_ma_domain_${g}.ldr`
            submodels.push({ name: wrapperName, parts: [makeRef(`wrap-${g}`, gSubName)] })
            rootParts.push(makeRef(`r-wrap-${g}`, wrapperName))
        } else {
            rootParts.push(makeRef(`r-grp-${g}`, gSubName))
        }

        selectedDefaults.push(optAId)
        g++
    }
    const groupCount = g

    // Pad remaining submodels up to exact targetSubmodels with optional auxiliary features
    let padIdx = 0
    while (submodels.length + numConfigs + numGlobalCst < targetSubmodels) {
        const need = targetSubmodels - (submodels.length + numConfigs + numGlobalCst)
        if (need >= 2) {
            const ptName = `pt_aux_${padIdx}.ldr`
            const ftName = `ft_oc_aux_${padIdx}.ldr`
            submodels.push({
                name: ptName,
                parts: [{ id: `aux-leaf-${padIdx}`, name: '3070b.dat', color: '27', position: { x: padIdx * 10, y: -8, z: 0 }, orientation: [...ID_ORIENT] }]
            })
            submodels.push({
                name: ftName,
                parts: [makeRef(`aux-ref-${padIdx}`, ptName)]
            })
            rootParts.push(makeRef(`r-aux-${padIdx}`, ftName))
        } else {
            const ftName = `ft_oc_aux_${padIdx}.ldr`
            submodels.push({
                name: ftName,
                parts: [{ id: `aux-direct-${padIdx}`, name: '3070b.dat', color: '27', position: { x: padIdx * 10, y: -8, z: 0 }, orientation: [...ID_ORIENT] }]
            })
            rootParts.push(makeRef(`r-aux-${padIdx}`, ftName))
        }
        padIdx++
    }

    // Global constraints (target XOR groups so OR group g=1 multi-selection stays valid)
    for (let c = 0; c < numGlobalCst; c++) {
        let targetG = (c * 3) % groupCount
        if (targetG % 3 === 1 && groupCount > 2) {
            targetG = (targetG + 1) % groupCount
        }
        const a = selectedDefaults[targetG] || 'ft_mc_core_chassis'
        const b = `ft_c_opt_${targetG}_b`
        const cstName = `ft_cst_rule_${c}(${a} -> !${b}).ldr`
        submodels.push({ name: cstName, parts: [] })
        rootParts.push(makeRef(`r-cst-${c}`, cstName))
    }

    // Configurations
    for (let c = 0; c < numConfigs; c++) {
        const picks = [...selectedDefaults]
        const cfgName = `ct_variant_${c} (${picks.join(' + ')}).ldr`
        submodels.unshift({ name: cfgName, parts: [] })
        rootParts.unshift(makeRef(`r-cfg-${c}`, cfgName))
    }

    return {
        doc: {
            version: 2,
            rootName: `Synthetic_${targetSubmodels}.ldr`,
            parts: rootParts,
            submodels
        },
        firstGroup: {
            optA: 'ft_c_opt_0_a',
            optB: 'ft_c_opt_0_b',
            orGroupId: groupCount > 1 ? 'ft_ma_or_subsystem_1' : null,
            orChildA: groupCount > 1 ? 'ft_c_opt_1_a' : null,
            orChildB: groupCount > 1 ? 'ft_c_opt_1_b' : null,
            selectedDefaults
        }
    }
}

/**
 * Strict UVL syntax validator & prototype AST roundtrip parser for EXP-5(b)
 */
function validateAndParseUvl(uvlText) {
    const lines = uvlText.split(/\r?\n/).filter(l => l.trim().length > 0)
    const errors = []
    if (lines[0]?.trim() !== 'features') {
        errors.push('Missing top-level "features" section')
    }

    let inConstraints = false
    const features = new Map()
    const constraints = []
    const stack = [] // { indent, type: 'feature'|'group', id?, groupKind? }

    for (let i = 1; i < lines.length; i++) {
        const raw = lines[i]
        const indent = raw.search(/\S/)
        const trimmed = raw.trim()

        if (trimmed === 'constraints') {
            inConstraints = true
            continue
        }

        if (inConstraints) {
            // Validate boolean constraint expression tokens & parens
            let depth = 0
            for (const ch of trimmed) {
                if (ch === '(') depth++
                else if (ch === ')') depth--
                if (depth < 0) errors.push(`Unbalanced ')' in constraint line ${i + 1}`)
            }
            if (depth !== 0) errors.push(`Unbalanced '(' in constraint line ${i + 1}`)
            const tokens = trimmed.match(/[A-Za-z0-9_]+/g) || []
            for (const tok of tokens) {
                if (!features.has(tok)) {
                    errors.push(`Unknown feature "${tok}" in constraint line ${i + 1}`)
                }
            }
            constraints.push(trimmed)
            continue
        }

        while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
            stack.pop()
        }

        if (['mandatory', 'optional', 'alternative', 'or'].includes(trimmed)) {
            const parentFeature = [...stack].reverse().find(s => s.type === 'feature')
            if (parentFeature && (trimmed === 'alternative' || trimmed === 'or')) {
                const f = features.get(parentFeature.id)
                if (f) f.groupLogic = trimmed === 'alternative' ? 'xor' : 'or'
            }
            stack.push({ indent, type: 'group', groupKind: trimmed })
        } else {
            const match = /^([A-Za-z0-9_.-]+)(\s+\{abstract\})?$/.exec(trimmed)
            if (!match) {
                errors.push(`Invalid UVL feature declaration at line ${i + 1}: "${trimmed}"`)
                continue
            }
            const id = match[1]
            const isAbstract = Boolean(match[2])
            const parentGroup = [...stack].reverse().find(s => s.type === 'group')
            const parentFeature = [...stack].reverse().find(s => s.type === 'feature')
            features.set(id, {
                id,
                nature: isAbstract ? 'abstract' : 'concrete',
                presence: parentGroup?.groupKind === 'mandatory' ? 'mandatory' : (parentGroup?.groupKind === 'optional' ? 'optional' : 'derived'),
                groupLogic: 'none',
                parentId: parentFeature?.id || null
            })
            stack.push({ indent, type: 'feature', id })
        }
    }

    return {
        valid: errors.length === 0,
        errors,
        featureCount: features.size,
        abstractCount: Array.from(features.values()).filter(f => f.nature === 'abstract').length,
        xorCount: Array.from(features.values()).filter(f => f.groupLogic === 'xor').length,
        orCount: Array.from(features.values()).filter(f => f.groupLogic === 'or').length,
        constraintCount: constraints.length,
        features,
        constraints
    }
}

function runExp1() {
    const scales = [12, 32, 64, 128, 256, 512]
    const iterations = 20
    const results = []

    for (const n of scales) {
        const { doc, firstGroup } = buildSyntheticUvrDocument(n)
        const mpd150Text = customDocumentToLDrawText(doc)
        const inputBytes = Buffer.byteLength(mpd150Text, 'utf8')

        // Warmup
        const warmUvr = parseUvrModel(mpd150Text)
        validateUvrSelection(warmUvr, 'ct_variant_0')
        deriveUvrVariant(warmUvr, 'ct_variant_0')
        exportUvrToUvl(warmUvr)

        const parseTimes = []
        const validateTimes = []
        const deriveTimes = []
        const uvlTimes = []

        if (global.gc) global.gc()
        const heapBefore = process.memoryUsage().heapUsed
        let lastDerived = null
        let lastUvl = ''

        for (let i = 0; i < iterations; i++) {
            const t0 = performance.now()
            const parsed = parseUvrModel(mpd150Text)
            const t1 = performance.now()
            const val = validateUvrSelection(parsed, 'ct_variant_0')
            const t2 = performance.now()
            const drv = deriveUvrVariant(parsed, 'ct_variant_0')
            const t3 = performance.now()
            const uvl = exportUvrToUvl(parsed)
            const t4 = performance.now()

            if (!val.valid || !drv.validation.valid) {
                throw new Error(`Unexpected invalid derivation at N=${n}`)
            }
            parseTimes.push(t1 - t0)
            validateTimes.push(t2 - t1)
            deriveTimes.push(t3 - t2)
            uvlTimes.push(t4 - t3)
            lastDerived = drv
            lastUvl = uvl
        }

        const heapBeforeGc = process.memoryUsage().heapUsed
        if (global.gc) global.gc()
        const heapAfterGc = process.memoryUsage().heapUsed
        const derivedBytes = Buffer.byteLength(lastDerived.ldrawText, 'utf8')
        const byteReductionPct = Number((((inputBytes - derivedBytes) / inputBytes) * 100).toFixed(2))
        const submodelPruningPct = Number((((doc.submodels.length - lastDerived.derivedDocument.submodels.length) / doc.submodels.length) * 100).toFixed(2))

        // Stress checks: _or multi-select vs 0-select + cycle guard
        let orValidMulti = true
        let orRejectedZero = true
        if (firstGroup.orGroupId) {
            const withBothOr = [...firstGroup.selectedDefaults.filter(x => x !== firstGroup.orChildA), firstGroup.orChildA, firstGroup.orChildB]
            const multiRes = validateUvrSelection(warmUvr, withBothOr)
            orValidMulti = multiRes.valid
            const withoutOr = firstGroup.selectedDefaults.filter(x => x !== firstGroup.orChildA)
            orRejectedZero = validateUvrSelection(warmUvr, withoutOr).violations.some(v => v.kind === 'group_or')
        }

        // Cycle negative test on injected cycle
        const cycDoc = {
            ...doc,
            submodels: [
                ...doc.submodels,
                { name: 'ft_ma_cyc1.ldr', parts: [{ id: 'c1', name: 'ft_ma_cyc2.ldr', submodel: 'ft_ma_cyc2.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...ID_ORIENT] }] },
                { name: 'ft_ma_cyc2.ldr', parts: [{ id: 'c2', name: 'ft_ma_cyc1.ldr', submodel: 'ft_ma_cyc1.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...ID_ORIENT] }] }
            ],
            parts: [
                ...doc.parts,
                { id: 'c0', name: 'ft_ma_cyc1.ldr', submodel: 'ft_ma_cyc1.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...ID_ORIENT] }
            ]
        }
        const cycValidation = validateUvrSelection(parseUvrModel(cycDoc), 'ct_variant_0')
        const cycleGuardCaught = cycValidation.violations.some(v => v.kind === 'cycle_detected')

        const uvlAudit = validateAndParseUvl(lastUvl)

        results.push({
            targetSubmodels: n,
            actualSubmodels: doc.submodels.length,
            featureCount: Object.keys(warmUvr.features).length,
            partModuleCount: Object.keys(warmUvr.parts).length,
            configCount: warmUvr.configurations.length,
            globalConstraintCount: warmUvr.globalConstraints.length,
            input150Bytes: inputBytes,
            derived100Bytes: derivedBytes,
            derivedSubmodels: lastDerived.derivedDocument.submodels.length,
            byteReductionPct,
            submodelPruningPct,
            allocDeltaBeforeGcMB: Number(((heapBeforeGc - heapBefore) / (1024 * 1024)).toFixed(3)),
            retainedHeapDeltaMB: Number(((heapAfterGc - heapBefore) / (1024 * 1024)).toFixed(3)),
            parseMs: summarize(parseTimes),
            validateMs: summarize(validateTimes),
            deriveMs: summarize(deriveTimes),
            uvlExportMs: summarize(uvlTimes),
            orGroupMultiValid: orValidMulti,
            orGroupZeroRejected: orRejectedZero,
            cycleGuardCaught,
            uvlSyntaxValid: uvlAudit.valid,
            uvlFeatureCount: uvlAudit.featureCount
        })
    }

    return results
}

function runExp2Programmatic() {
    const iterations = 20
    const models = [
        {
            name: 'FPV_Drone_150',
            buildDoc: createFpvDroneUvrDocument,
            targetSubmodel: 'pt_cover_sm.ldr',
            buildOps: () => {
                const base = [
                    new ColorOperation('op-base-col', 'u1', '0.1.0', 100, ['fc-pcb'], ['72'], '71'),
                    new MoveOperation('op-base-mov', 'u1', '0.1.0', 200, ['cov-sm-tile'], new Vector3(0, -2, 0))
                ]
                const brA = [
                    ...base,
                    new ColorOperation('op-a-col', 'u1', '0.2.0', 300, ['cov-sm-tile'], ['9'], '4'),
                    new InsertOperation('op-a-cam', 'u1', '0.2.0', 310, ['cam-fpv-1'], ['3024.dat'], ['0'], [new Vector3(0, -16, 20)], [new Euler()])
                ]
                const brB = [
                    ...base,
                    new ColorOperation('op-b-col', 'u2', '0.3.0', 320, ['cov-sm-tile'], ['9'], '14'),
                    new InsertOperation('op-b-gps', 'u2', '0.3.0', 330, ['gps-mod-1'], ['3070b.dat'], ['14'], [new Vector3(0, -16, -20)], [new Euler()])
                ]
                return { base, brA, brB, keepOpId: 'op-b-col' }
            }
        },
        {
            name: 'Modular_Automation_Cell_150',
            buildDoc: createModularAutomationCellUvrDocument,
            targetSubmodel: 'pt_cell_base_plate.ldr',
            buildOps: () => {
                const base = [
                    new ColorOperation('ac-base-c1', 'u1', '0.1.0', 100, ['ac-base-1'], ['72'], '71')
                ]
                const brA = [
                    ...base,
                    new MoveOperation('ac-a-m1', 'u1', '0.2.0', 200, ['ac-gr-body'], new Vector3(0, 8, 0))
                ]
                const brB = [
                    ...base,
                    new MoveOperation('ac-b-m1', 'u2', '0.3.0', 210, ['ac-gr-body'], new Vector3(0, 12, 0)),
                    new InsertOperation('ac-b-ins', 'u2', '0.3.0', 220, ['ac-beac-1'], ['4073.dat'], ['4'], [new Vector3(0, -16, 0)], [new Euler()])
                ]
                return { base, brA, brB, keepOpId: 'ac-a-m1' }
            }
        }
    ]

    const out = []
    for (const m of models) {
        const baseDoc = m.buildDoc()
        const { base, brA, brB, keepOpId } = m.buildOps()
        const mergeTimes = []
        let validVariants = 0
        let totalVariants = 0
        let conflictCount = 0
        let compatibleCount = 0

        for (let i = 0; i < iterations; i++) {
            const t0 = performance.now()
            const plan = createMergePlan([base, brA, brB])
            const resolved = resolveMergeConflict(plan, plan.conflicts[0].conflictId, [keepOpId])
            const finalized = finalizeMergedOperations(resolved, 'u1', '0.4.0')
            const mergedDoc = applyOperationsToCustomDocument(baseDoc, finalized, m.targetSubmodel)
            const mergedUvr = parseUvrModel(mergedDoc)
            const derivedResults = mergedUvr.configurations.map(cfg => deriveUvrVariant(mergedUvr, cfg.id))
            const t1 = performance.now()

            mergeTimes.push(t1 - t0)
            conflictCount = plan.conflicts.length
            compatibleCount = plan.compatibleCount
            totalVariants = derivedResults.length
            validVariants = derivedResults.filter(r => r.validation.valid).length
        }

        out.push({
            model: m.name,
            submodels: baseDoc.submodels.length,
            conflictsDetected: conflictCount,
            compatibleStepsPreserved: compatibleCount,
            totalVariants,
            postMergeValidVariants: validVariants,
            postMergeValidityPct: Number(((validVariants / totalVariants) * 100).toFixed(1)),
            endToEndMergePlusDeriveMs: summarize(mergeTimes)
        })
    }
    return out
}

function runUvlRoundtripChecks() {
    const models = [
        { name: 'FPV_Drone_150', doc: createFpvDroneUvrDocument() },
        { name: 'Modular_Automation_Cell_150', doc: createModularAutomationCellUvrDocument() }
    ]
    return models.map(({ name, doc }) => {
        const uvr = parseUvrModel(doc)
        const uvl = exportUvrToUvl(uvr)
        const parsed = validateAndParseUvl(uvl)

        const sourceFeatureCount = Object.keys(uvr.features).length
        const sourceXorCount = Object.values(uvr.features).filter(f => f.groupLogic === 'xor').length
        const sourceOrCount = Object.values(uvr.features).filter(f => f.groupLogic === 'or').length
        const sourceLocalCst = Object.values(uvr.features).reduce((acc, f) => acc + f.localConstraints.reduce((s, c) => s + c.targets.length, 0), 0)
        const sourceCstTotal = sourceLocalCst + uvr.globalConstraints.length

        return {
            model: name,
            uvlBytes: Buffer.byteLength(uvl, 'utf8'),
            uvlValid: parsed.valid,
            errors: parsed.errors,
            sourceFeatureCount,
            roundtripFeatureCount: parsed.featureCount,
            featureParityPct: Number(((parsed.featureCount / sourceFeatureCount) * 100).toFixed(1)),
            sourceXorCount,
            roundtripXorCount: parsed.xorCount,
            sourceOrCount,
            roundtripOrCount: parsed.orCount,
            sourceConstraintCount: sourceCstTotal,
            roundtripConstraintCount: parsed.constraintCount,
            constraintParityPct: Number(((parsed.constraintCount / sourceCstTotal) * 100).toFixed(1))
        }
    })
}

const payload = {
    generatedAt: new Date().toISOString(),
    nodeVersion: process.version,
    exp1_uvrScaling: runExp1(),
    exp2_mergeXuvr: runExp2Programmatic(),
    exp5b_uvlRoundtrip: runUvlRoundtripChecks()
}

const outPath = path.join(os.tmpdir(), 'lcs-exp-uvr-results.json')
writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8')
console.log(JSON.stringify({ outPath, exp1Count: payload.exp1_uvrScaling.length, exp2: payload.exp2_mergeXuvr, uvlRoundtrip: payload.exp5b_uvlRoundtrip }, null, 2))
