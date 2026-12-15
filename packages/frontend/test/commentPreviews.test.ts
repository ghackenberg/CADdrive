import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { formatPartHref, parsePartHref, Part } from '../src/scripts/functions/commentContent'
import { groupCommentPartsForPreview } from '../src/scripts/functions/commentPreviews'

describe('commentPreviews & variant Part references', () => {
    it('roundtrips variantKey and variantLabel through formatPartHref and parsePartHref', () => {
        const href = formatPartHref({
            productId: 'p1',
            versionId: 'v2',
            objectPath: '0.3.1',
            display: 'inline',
            versionLabel: '1.4.0',
            variantKey: 'longrange',
            variantLabel: 'Long Range'
        })
        assert.equal(href, '/products/p1/versions/v2/objects/0.3.1?v=1.4.0&cfg=longrange&cv=Long%20Range')

        const parsed = parsePartHref(href, 'Rotor Arm')
        assert.ok(parsed)
        assert.equal(parsed.versionId, 'v2')
        assert.equal(parsed.versionLabel, '1.4.0')
        assert.equal(parsed.variantKey, 'longrange')
        assert.equal(parsed.variantLabel, 'Long Range')
        assert.equal(parsed.objectPath, '0.3.1')
    })

    it('groups parts by (versionId, variantKey), deduplicates objectPaths, and respects maxGroups', () => {
        const parts: Part[] = [
            { productId: 'p1', versionId: 'v2', objectPath: '0.1', objectName: 'Frame', versionLabel: '1.4.0', variantKey: 'longrange', variantLabel: 'Long Range' },
            { productId: 'p1', versionId: 'v2', objectPath: '0.2', objectName: 'Bracket', versionLabel: '1.4.0', variantKey: 'longrange', variantLabel: 'Long Range' },
            { productId: 'p1', versionId: 'v2', objectPath: '0.1', objectName: 'Frame', versionLabel: '1.4.0', variantKey: 'longrange', variantLabel: 'Long Range' },
            { productId: 'p1', versionId: 'v2', objectPath: '0.3', objectName: 'Canopy', versionLabel: '1.4.0', variantKey: 'freestyle', variantLabel: 'Freestyle' },
            { productId: 'p1', versionId: 'v1', objectPath: '0.4', objectName: 'Old Arm', versionLabel: '1.3.0' }
        ]

        const groups = groupCommentPartsForPreview(parts, 2)
        assert.equal(groups.length, 2)
        assert.equal(groups[0].versionId, 'v2')
        assert.equal(groups[0].variantKey, 'longrange')
        assert.deepEqual(groups[0].objectPaths, ['0.1', '0.2'])
        assert.equal(groups[1].versionId, 'v2')
        assert.equal(groups[1].variantKey, 'freestyle')
        assert.deepEqual(groups[1].objectPaths, ['0.3'])
    })
})
