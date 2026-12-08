import assert from 'node:assert/strict'
import test from 'node:test'

import {
    createFpvDroneUvrDocument,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    parseUvrModel
} from 'productboard-ldraw'

import {
    computeRelocatedFeatureIds,
    computeSyncGaps,
    formatSyncNotice,
    hasFeature,
    otherSide,
    projectSelection,
    syncActivateFeatures,
    syncSelectNamedVariant,
    syncToggleFeature
} from '../src/scripts/functions/compareSync'

const IDENTITY_ORIENTATION = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
]

function makePart(
    id: string,
    name: string,
    submodel?: string
): CustomLDrawModelPart {
    return {
        id,
        name,
        color: '16',
        position: { x: 0, y: 0, z: 0 },
        orientation: [...IDENTITY_ORIENTATION],
        ...(submodel ? { submodel } : {})
    }
}

function cloneDoc(doc: CustomLDrawDocument): CustomLDrawDocument {
    return JSON.parse(JSON.stringify(doc)) as CustomLDrawDocument
}

function createDocWithOptionalFeature(featureName: string, brick = '3001.dat'): CustomLDrawDocument {
    const doc = cloneDoc(createFpvDroneUvrDocument())
    doc.parts.push(makePart(`root-${featureName}`, `${featureName}.ldr`, `${featureName}.ldr`))
    doc.submodels.push({
        name: `${featureName}.ldr`,
        parts: [makePart(`part-${featureName}`, brick)]
    })
    return doc
}

test('1. R1: toggling shared optional feature mirrors from A to B without notice', () => {
    const docA = createDocWithOptionalFeature('ft_oc_roof_rack')
    const docB = createDocWithOptionalFeature('ft_oc_roof_rack')
    const uvrA = parseUvrModel(docA)
    const uvrB = parseUvrModel(docB)

    const initial = {
        a: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small'],
        b: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small']
    }

    const turnedOn = syncToggleFeature({ uvrA, uvrB }, initial, 'a', 'ft_oc_roof_rack', true)
    assert.equal(turnedOn.notice, null)
    assert.ok(turnedOn.selA.includes('ft_oc_roof_rack'))
    assert.ok(turnedOn.selB.includes('ft_oc_roof_rack'))

    const turnedOff = syncToggleFeature(
        { uvrA, uvrB },
        { a: turnedOn.selA, b: turnedOn.selB },
        'a',
        'ft_oc_roof_rack',
        true
    )
    assert.equal(turnedOff.notice, null)
    assert.equal(turnedOff.selA.includes('ft_oc_roof_rack'), false)
    assert.equal(turnedOff.selB.includes('ft_oc_roof_rack'), false)
})

test('2. R2: same feature ID under a different parent activates B own ancestor chain and computeRelocatedFeatureIds flags it', () => {
    const docA = cloneDoc(createFpvDroneUvrDocument())
    docA.parts.push(makePart('root-kit-a', 'ft_oa_custom_kit.ldr', 'ft_oa_custom_kit.ldr'))
    docA.submodels.push(
        {
            name: 'ft_oa_custom_kit.ldr',
            parts: [makePart('ref-wheels-a', 'ft_oc_sport_wheels.ldr', 'ft_oc_sport_wheels.ldr')]
        },
        {
            name: 'ft_oc_sport_wheels.ldr',
            parts: [makePart('wheels-brick-a', '3001.dat')]
        }
    )

    const docB = cloneDoc(createFpvDroneUvrDocument())
    docB.parts.push(makePart('root-chassis-b', 'ft_oa_chassis_mods.ldr', 'ft_oa_chassis_mods.ldr'))
    docB.submodels.push(
        {
            name: 'ft_oa_chassis_mods.ldr',
            parts: [makePart('ref-wheels-b', 'ft_oc_sport_wheels.ldr', 'ft_oc_sport_wheels.ldr')]
        },
        {
            name: 'ft_oc_sport_wheels.ldr',
            parts: [makePart('wheels-brick-b', '3001.dat')]
        }
    )

    const uvrA = parseUvrModel(docA)
    const uvrB = parseUvrModel(docB)

    const relocated = computeRelocatedFeatureIds(uvrA, uvrB)
    assert.ok(relocated.has('ft_oc_sport_wheels'))
    assert.equal(relocated.has('ft_c_frame_small'), false)

    const initial = {
        a: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small'],
        b: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small']
    }

    // Activate via A's chain ['ft_oa_custom_kit', 'ft_oc_sport_wheels']
    const res = syncActivateFeatures(
        { uvrA, uvrB },
        initial,
        'a',
        ['ft_oa_custom_kit', 'ft_oc_sport_wheels'],
        true
    )
    assert.equal(res.notice, null)
    assert.ok(res.selA.includes('ft_oa_custom_kit'))
    assert.ok(res.selA.includes('ft_oc_sport_wheels'))
    assert.ok(res.selB.includes('ft_oa_chassis_mods'))
    assert.ok(res.selB.includes('ft_oc_sport_wheels'))
    assert.equal(res.selB.includes('ft_oa_custom_kit'), false)
})

test('3. R3: xor choice on A deselects differing XOR siblings on B', () => {
    const docA = cloneDoc(createFpvDroneUvrDocument())
    const docB = cloneDoc(createFpvDroneUvrDocument())
    // Add an extra XOR sibling only on B under ft_ma_xor_battery_size
    const battGroupB = docB.submodels.find(s => s.name === 'ft_ma_xor_battery_size.ldr')
    assert.ok(battGroupB)
    battGroupB.parts.push(makePart('f-bat-xl', 'ft_c_batt_xl.ldr', 'ft_c_batt_xl.ldr'))
    docB.submodels.push({
        name: 'ft_c_batt_xl.ldr',
        parts: [makePart('bat-xl-brick', '3001.dat')]
    })

    const uvrA = parseUvrModel(docA)
    const uvrB = parseUvrModel(docB)

    const res = syncToggleFeature(
        { uvrA, uvrB },
        {
            a: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small'],
            b: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_xl', 'ft_c_prop_small']
        },
        'a',
        'ft_c_batt_medium',
        true
    )

    assert.equal(res.notice, null)
    assert.ok(res.selA.includes('ft_c_batt_medium'))
    assert.equal(res.selA.includes('ft_c_batt_small'), false)
    assert.ok(res.selB.includes('ft_c_batt_medium'))
    assert.equal(res.selB.includes('ft_c_batt_xl'), false)
})

test('4. R4: option only in A leaves B unchanged and emits missing-option notice for side b', () => {
    const docA = createDocWithOptionalFeature('ft_oc_roof_rack')
    const docB = cloneDoc(createFpvDroneUvrDocument())
    const uvrA = parseUvrModel(docA)
    const uvrB = parseUvrModel(docB)

    const initialB = ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small']
    const res = syncToggleFeature(
        { uvrA, uvrB },
        { a: [...initialB], b: [...initialB] },
        'a',
        'ft_oc_roof_rack',
        true
    )

    assert.ok(res.selA.includes('ft_oc_roof_rack'))
    assert.deepEqual(res.selB, initialB)
    assert.ok(res.notice)
    assert.equal(res.notice.kind, 'missing-option')
    assert.equal(res.notice.side, 'b')
    assert.equal(formatSyncNotice(res.notice, 'v2'), '‘Roof Rack’ isn’t in v2 — v2 stays as is')
})

test('5. R5: xor choice missing in B keeps B current choice and sets keptLabel', () => {
    const docA = cloneDoc(createFpvDroneUvrDocument())
    const docB = cloneDoc(createFpvDroneUvrDocument())
    // Add shared XOR group ft_ma_xor_tail: A has ft_c_wing & ft_c_spoiler, B has ft_c_wing only
    docA.parts.push(makePart('root-tail-a', 'ft_ma_xor_tail.ldr', 'ft_ma_xor_tail.ldr'))
    docA.submodels.push(
        {
            name: 'ft_ma_xor_tail.ldr',
            parts: [
                makePart('tail-wing-a', 'ft_c_wing.ldr', 'ft_c_wing.ldr'),
                makePart('tail-spoiler-a', 'ft_c_spoiler.ldr', 'ft_c_spoiler.ldr')
            ]
        },
        { name: 'ft_c_wing.ldr', parts: [makePart('wing-part-a', '3001.dat')] },
        { name: 'ft_c_spoiler.ldr', parts: [makePart('spoiler-part-a', '3002.dat')] }
    )

    docB.parts.push(makePart('root-tail-b', 'ft_ma_xor_tail.ldr', 'ft_ma_xor_tail.ldr'))
    docB.submodels.push(
        {
            name: 'ft_ma_xor_tail.ldr',
            parts: [makePart('tail-wing-b', 'ft_c_wing.ldr', 'ft_c_wing.ldr')]
        },
        { name: 'ft_c_wing.ldr', parts: [makePart('wing-part-b', '3001.dat')] }
    )

    const uvrA = parseUvrModel(docA)
    const uvrB = parseUvrModel(docB)

    const res = syncToggleFeature(
        { uvrA, uvrB },
        {
            a: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small', 'ft_c_wing'],
            b: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small', 'ft_c_wing']
        },
        'a',
        'ft_c_spoiler',
        true
    )

    assert.ok(res.selA.includes('ft_c_spoiler'))
    assert.ok(res.selB.includes('ft_c_wing'))
    assert.equal(res.selB.includes('ft_c_spoiler'), false)
    assert.ok(res.notice)
    assert.equal(res.notice.kind, 'missing-choice')
    assert.equal(res.notice.side, 'b')
    assert.equal(res.notice.keptLabel, 'Wing')
    assert.equal(formatSyncNotice(res.notice, 'v2'), 'v2 has no ‘Spoiler’ — keeps ‘Wing’')
})

test('6. R6: selecting a shared named variant applies each side own configuration definition', () => {
    const docA = cloneDoc(createFpvDroneUvrDocument())
    const docB = cloneDoc(createFpvDroneUvrDocument())
    // Redefine ct_freestyle in B to use ft_c_batt_small instead of ft_c_batt_medium
    const freestyleB = docB.submodels.find(s => s.name.startsWith('ct_freestyle'))
    assert.ok(freestyleB)
    freestyleB.name = 'ct_freestyle (ft_c_frame_small + ft_c_cover_small + ft_c_batt_small + ft_c_prop_medium).ldr'
    const freestylePartB = docB.parts.find(p => p.name.startsWith('ct_freestyle'))
    assert.ok(freestylePartB)
    freestylePartB.name = freestyleB.name
    freestylePartB.submodel = freestyleB.name

    const uvrA = parseUvrModel(docA)
    const uvrB = parseUvrModel(docB)

    const res = syncSelectNamedVariant(
        { uvrA, uvrB },
        {
            a: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small'],
            b: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small']
        },
        'a',
        'ct_freestyle',
        true
    )

    assert.equal(res.notice, null)
    assert.ok(res.selA.includes('ft_c_batt_medium'))
    assert.ok(res.selB.includes('ft_c_batt_small'))
    assert.ok(res.selB.includes('ft_c_prop_medium'))
})

test('7. R7: named variant missing in B projects features onto B and emits missing-variant notice', () => {
    const docA = cloneDoc(createFpvDroneUvrDocument())
    const docB = cloneDoc(createFpvDroneUvrDocument())
    // Add custom named variant ct_sport in A only
    const sportName = 'ct_sport (ft_c_frame_small + ft_c_cover_small + ft_c_batt_medium + ft_c_prop_medium).ldr'
    docA.parts.push(makePart('cfg-sport', sportName, sportName))
    docA.submodels.push({ name: sportName, parts: [] })

    const uvrA = parseUvrModel(docA)
    const uvrB = parseUvrModel(docB)

    const res = syncSelectNamedVariant(
        { uvrA, uvrB },
        {
            a: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small'],
            b: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small']
        },
        'a',
        'ct_sport',
        true
    )

    assert.ok(res.selA.includes('ft_c_batt_medium'))
    assert.ok(res.selB.includes('ft_c_batt_medium'))
    assert.ok(res.selB.includes('ft_c_prop_medium'))
    assert.ok(res.notice)
    assert.equal(res.notice.kind, 'missing-variant')
    assert.equal(res.notice.side, 'b')
    assert.equal(formatSyncNotice(res.notice, 'v2'), 'v2 has no saved variant ‘Sport’ — showing the closest match')
})

test('8. R8: REQ/EXCL rule in B blocks update on B, preserves B selection, and emits rule-blocked notice', () => {
    const docA = createDocWithOptionalFeature('ft_oc_turbo')
    const docB = cloneDoc(createFpvDroneUvrDocument())
    // In B, ft_oc_turbo excludes ft_c_frame_small
    docB.parts.push(makePart('root-turbo-b', 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr', 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr'))
    docB.submodels.push({
        name: 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr',
        parts: [makePart('turbo-part-b', '3062b.dat')]
    })

    const uvrA = parseUvrModel(docA)
    const uvrB = parseUvrModel(docB)

    const initialB = ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small']
    const res = syncToggleFeature(
        { uvrA, uvrB },
        { a: [...initialB], b: [...initialB] },
        'a',
        'ft_oc_turbo',
        true
    )

    assert.ok(res.selA.includes('ft_oc_turbo'))
    assert.deepEqual(res.selB, initialB)
    assert.ok(res.notice)
    assert.equal(res.notice.kind, 'rule-blocked')
    assert.equal(res.notice.side, 'b')
    assert.equal(formatSyncNotice(res.notice, 'v2'), 'Couldn’t apply ‘Turbo’ in v2 — a rule there prevents it')
})

test('9. linked=false updates only the clicked side and returns null notice', () => {
    const docA = createDocWithOptionalFeature('ft_oc_roof_rack')
    const docB = createDocWithOptionalFeature('ft_oc_roof_rack')
    const uvrA = parseUvrModel(docA)
    const uvrB = parseUvrModel(docB)

    const initialB = ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small']
    const res = syncToggleFeature(
        { uvrA, uvrB },
        { a: [...initialB], b: [...initialB] },
        'a',
        'ft_oc_roof_rack',
        false
    )

    assert.ok(res.selA.includes('ft_oc_roof_rack'))
    assert.deepEqual(res.selB, initialB)
    assert.equal(res.notice, null)
    assert.equal(otherSide('a'), 'b')
    assert.equal(otherSide('b'), 'a')
    assert.equal(hasFeature(uvrA, 'ft_oc_roof_rack'), true)
})

test('10. projectSelection handles relink projection including mutual REQ units and blocked IDs', () => {
    const docA = createDocWithOptionalFeature('ft_oc_turbo')
    docA.parts.push(makePart('root-beacon-a', 'ft_oc_beacon.ldr', 'ft_oc_beacon.ldr'))
    docA.submodels.push({ name: 'ft_oc_beacon.ldr', parts: [makePart('bcn-a', '4073.dat')] })

    const docB = cloneDoc(createFpvDroneUvrDocument())
    docB.parts.push(
        makePart('root-turbo-b', 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr', 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr'),
        makePart('root-beacon-b', 'ft_oc_beacon.ldr', 'ft_oc_beacon.ldr')
    )
    docB.submodels.push(
        { name: 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr', parts: [makePart('tb-b', '3062b.dat')] },
        { name: 'ft_oc_beacon.ldr', parts: [makePart('bcn-b', '4073.dat')] }
    )

    const uvrA = parseUvrModel(docA)
    const uvrB = parseUvrModel(docB)

    // Switch B from large frame (Long Range) back to small frame + cover + beacon while turbo is blocked by ft_c_frame_small
    const proj = projectSelection(
        uvrA,
        uvrB,
        ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small', 'ft_oc_beacon', 'ft_oc_turbo'],
        ['ft_c_frame_large', 'ft_c_cover_large', 'ft_c_batt_large', 'ft_c_prop_large']
    )

    assert.ok(proj.sel.includes('ft_c_frame_small'))
    assert.ok(proj.sel.includes('ft_c_cover_small'))
    assert.ok(proj.sel.includes('ft_c_batt_small'))
    assert.ok(proj.sel.includes('ft_c_prop_small'))
    assert.ok(proj.sel.includes('ft_oc_beacon'))
    assert.equal(proj.sel.includes('ft_oc_turbo'), false)
    assert.deepEqual(proj.blocked, ['ft_oc_turbo'])
})

test('11. computeSyncGaps returns empty when aligned and reports only-in-a, only-in-b, rule-blocked, and different-choice', () => {
    const docA = createDocWithOptionalFeature('ft_oc_only_a')
    docA.parts.push(makePart('root-turbo-a', 'ft_oc_turbo.ldr', 'ft_oc_turbo.ldr'))
    docA.submodels.push({ name: 'ft_oc_turbo.ldr', parts: [makePart('tb-a', '3062b.dat')] })

    const docB = createDocWithOptionalFeature('ft_oc_only_b')
    docB.parts.push(makePart('root-turbo-b', 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr', 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr'))
    docB.submodels.push({ name: 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr', parts: [makePart('tb-b', '3062b.dat')] })

    const uvrA = parseUvrModel(docA)
    const uvrB = parseUvrModel(docB)

    const alignedSel = ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small']
    assert.deepEqual(computeSyncGaps({ uvrA, uvrB }, alignedSel, alignedSel), [])

    const selA = [...alignedSel, 'ft_oc_only_a', 'ft_oc_turbo']
    const selB = ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_medium', 'ft_c_prop_small', 'ft_oc_only_b']
    const gaps = computeSyncGaps({ uvrA, uvrB }, selA, selB)

    const byId = new Map(gaps.map(g => [g.featureId, g]))
    assert.equal(byId.get('ft_oc_only_a')?.reason, 'only-in-a')
    assert.equal(byId.get('ft_oc_only_b')?.reason, 'only-in-b')
    assert.equal(byId.get('ft_oc_turbo')?.reason, 'rule-blocked')
    assert.equal(byId.get('ft_c_batt_small')?.reason, 'different-choice')
    assert.equal(byId.get('ft_c_batt_medium')?.reason, 'different-choice')
})
