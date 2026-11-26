import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import { FirebaseRuntime, setFirebaseRuntimeForTesting } from '../src/firebase'
import {
    hasLDrawIndexLoaded,
    hasLDrawPartThumbnailSync,
    resolveLDrawPartUrlSync,
    resolveLDrawStoragePathSync,
    setLDrawIndexManifestForTesting
} from '../src/ldraw'

const MOCK_RUNTIME = {
    config: {
        projectId: 'caddrive-prod',
        storageBucket: 'caddrive-prod.firebasestorage.app'
    },
    useEmulators: false
} as unknown as FirebaseRuntime

function resetState(): void {
    setLDrawIndexManifestForTesting(null)
    setFirebaseRuntimeForTesting(null)
}

test('resolveLDrawPartUrlSync avoids double parts/ prefix and normalizes casing without manifest', () => {
    try {
        setFirebaseRuntimeForTesting(MOCK_RUNTIME)
        setLDrawIndexManifestForTesting(null)

        assert.equal(
            resolveLDrawPartUrlSync('LDConfig.ldr'),
            'https://firebasestorage.googleapis.com/v0/b/caddrive-prod.firebasestorage.app/o/ldraw-library%2Fassets%2Fldconfig.ldr?alt=media'
        )
        assert.equal(
            resolveLDrawPartUrlSync('3005.png'),
            'https://firebasestorage.googleapis.com/v0/b/caddrive-prod.firebasestorage.app/o/ldraw-library%2Fassets%2Fparts%2F3005.png?alt=media'
        )
        assert.equal(
            resolveLDrawPartUrlSync('parts/3005.dat'),
            'https://firebasestorage.googleapis.com/v0/b/caddrive-prod.firebasestorage.app/o/ldraw-library%2Fassets%2Fparts%2F3005.dat?alt=media'
        )
        assert.equal(
            resolveLDrawPartUrlSync('parts/parts/s/3005S01.DAT'),
            'https://firebasestorage.googleapis.com/v0/b/caddrive-prod.firebasestorage.app/o/ldraw-library%2Fassets%2Fparts%2Fs%2F3005s01.dat?alt=media'
        )
        assert.equal(
            resolveLDrawPartUrlSync('p/stud.dat'),
            'https://firebasestorage.googleapis.com/v0/b/caddrive-prod.firebasestorage.app/o/ldraw-library%2Fassets%2Fp%2Fstud.dat?alt=media'
        )
        assert.equal(
            resolveLDrawPartUrlSync('parts/p/48/4-4CYLI.DAT'),
            'https://firebasestorage.googleapis.com/v0/b/caddrive-prod.firebasestorage.app/o/ldraw-library%2Fassets%2Fp%2F48%2F4-4cyli.dat?alt=media'
        )
        assert.equal(
            resolveLDrawPartUrlSync('s\\3005S01.DAT'),
            'https://firebasestorage.googleapis.com/v0/b/caddrive-prod.firebasestorage.app/o/ldraw-library%2Fassets%2Fparts%2Fs%2F3005s01.dat?alt=media'
        )
        assert.equal(
            resolveLDrawPartUrlSync('48\\4-4cyli.dat'),
            'https://firebasestorage.googleapis.com/v0/b/caddrive-prod.firebasestorage.app/o/ldraw-library%2Fassets%2Fp%2F48%2F4-4cyli.dat?alt=media'
        )
        assert.equal(
            resolveLDrawPartUrlSync('./parts/./s/3005S01.DAT'),
            'https://firebasestorage.googleapis.com/v0/b/caddrive-prod.firebasestorage.app/o/ldraw-library%2Fassets%2Fparts%2Fs%2F3005s01.dat?alt=media'
        )
        assert.equal(
            resolveLDrawPartUrlSync('8\\4-4cyli.dat'),
            'https://firebasestorage.googleapis.com/v0/b/caddrive-prod.firebasestorage.app/o/ldraw-library%2Fassets%2Fp%2F8%2F4-4cyli.dat?alt=media'
        )
        assert.equal(hasLDrawIndexLoaded(), false)
        assert.equal(
            resolveLDrawPartUrlSync('models/Car.LDR'),
            'https://firebasestorage.googleapis.com/v0/b/caddrive-prod.firebasestorage.app/o/ldraw-library%2Fassets%2Fmodels%2Fcar.ldr?alt=media'
        )
        assert.equal(resolveLDrawPartUrlSync('https://example.com/part.dat'), 'https://example.com/part.dat')
        assert.equal(resolveLDrawPartUrlSync('blob:http://localhost/123'), 'blob:http://localhost/123')

        setFirebaseRuntimeForTesting(null)
        assert.equal(resolveLDrawPartUrlSync('/rest/parts/3005.dat'), '/rest/parts/3005.dat')
        assert.equal(hasLDrawPartThumbnailSync('3005'), null)
    } finally {
        resetState()
    }
})

test('resolveLDrawStoragePathSync and hasLDrawPartThumbnailSync work with compact v2 lowercase manifest', () => {
    try {
        setFirebaseRuntimeForTesting(MOCK_RUNTIME)
        setLDrawIndexManifestForTesting({
            version: 2,
            generatedAt: '2026-11-26T00:00:00Z',
            mode: 'all',
            layout: 'lowercase',
            assetPrefix: 'ldraw-library/assets',
            ldConfigPath: 'ldraw-library/assets/ldconfig.ldr',
            p: ['stud.dat', '48/4-4cyli.dat'],
            models: ['car.ldr'],
            thumbnails: ['3005', '3004']
        })

        assert.equal(resolveLDrawStoragePathSync('LDConfig.ldr'), 'ldraw-library/assets/ldconfig.ldr')
        assert.equal(resolveLDrawStoragePathSync('parts/stud.dat'), 'ldraw-library/assets/p/stud.dat')
        assert.equal(resolveLDrawStoragePathSync('parts/48/4-4cyli.dat'), 'ldraw-library/assets/p/48/4-4cyli.dat')
        assert.equal(resolveLDrawStoragePathSync('parts/car.ldr'), 'ldraw-library/assets/models/car.ldr')
        assert.equal(resolveLDrawStoragePathSync('parts/parts/s/3005s01.dat'), 'ldraw-library/assets/parts/s/3005s01.dat')
        assert.equal(resolveLDrawStoragePathSync('3005.png'), 'ldraw-library/assets/parts/3005.png')

        assert.equal(hasLDrawIndexLoaded(), true)
        assert.equal(hasLDrawPartThumbnailSync('3005'), true)
        assert.equal(hasLDrawPartThumbnailSync('3005.png'), true)
        assert.equal(hasLDrawPartThumbnailSync('3022'), false)
    } finally {
        resetState()
    }
})

test('resolveLDrawStoragePathSync remains backwards compatible with v1 manifest maps', () => {
    try {
        setLDrawIndexManifestForTesting({
            version: 1,
            generatedAt: '2026-11-26T00:00:00Z',
            files: {
                'LDConfig.ldr': 'ldraw-library/assets/LDConfig.ldr'
            },
            lowerFiles: {
                'ldconfig.ldr': 'ldraw-library/assets/LDConfig.ldr',
                '3005.dat': 'ldraw-library/assets/parts/3005.dat'
            }
        })

        assert.equal(resolveLDrawStoragePathSync('LDConfig.ldr'), 'ldraw-library/assets/LDConfig.ldr')
        assert.equal(resolveLDrawStoragePathSync('parts/3005.DAT'), 'ldraw-library/assets/parts/3005.dat')
        assert.equal(hasLDrawPartThumbnailSync('3005'), null)
    } finally {
        resetState()
    }
})
