import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import {
    buildStorageMediaUrl,
    FirebaseRuntime,
    getFunctionsEndpoint,
    isEmulatorsEnabled,
    resolveEmulatorHost,
    resolveFirebaseConfig
} from '../src/firebase'

interface MockWindow {
    location?: {
        hostname?: string
        search?: string
    }
    localStorage?: {
        getItem(key: string): string | null
    }
}

interface MutableGlobalScope {
    window?: MockWindow
    fetch?: typeof fetch
    __CADDRIVE_USE_EMULATORS__?: boolean
    __CADDRIVE_FIREBASE_CONFIG__?: Record<string, string>
}

function makeRuntime(useEmulators: boolean, projectId = 'caddrive-dev'): FirebaseRuntime {
    return {
        config: {
            projectId,
            storageBucket: `${projectId}.firebasestorage.app`
        },
        useEmulators
    } as unknown as FirebaseRuntime
}

function withMockEnv(
    setup: {
        window?: MockWindow
        fetch?: typeof fetch
        useEmulatorsGlobal?: boolean
        firebaseConfigGlobal?: Record<string, string>
    },
    fn: () => void | Promise<void>
): Promise<void> {
    const scope = globalThis as unknown as MutableGlobalScope
    const hadWindow = Object.prototype.hasOwnProperty.call(scope, 'window')
    const prevWindow = scope.window
    const hadFetch = Object.prototype.hasOwnProperty.call(scope, 'fetch')
    const prevFetch = scope.fetch
    const hadUseEmulators = Object.prototype.hasOwnProperty.call(scope, '__CADDRIVE_USE_EMULATORS__')
    const prevUseEmulators = scope.__CADDRIVE_USE_EMULATORS__
    const hadConfig = Object.prototype.hasOwnProperty.call(scope, '__CADDRIVE_FIREBASE_CONFIG__')
    const prevConfig = scope.__CADDRIVE_FIREBASE_CONFIG__

    if (setup.window === undefined) {
        delete scope.window
    } else {
        scope.window = setup.window
    }
    if (setup.fetch === undefined) {
        delete scope.fetch
    } else {
        scope.fetch = setup.fetch
    }
    if (setup.useEmulatorsGlobal === undefined) {
        delete scope.__CADDRIVE_USE_EMULATORS__
    } else {
        scope.__CADDRIVE_USE_EMULATORS__ = setup.useEmulatorsGlobal
    }
    if (setup.firebaseConfigGlobal === undefined) {
        delete scope.__CADDRIVE_FIREBASE_CONFIG__
    } else {
        scope.__CADDRIVE_FIREBASE_CONFIG__ = setup.firebaseConfigGlobal
    }

    const restore = () => {
        if (hadWindow) {
            scope.window = prevWindow
        } else {
            delete scope.window
        }
        if (hadFetch) {
            scope.fetch = prevFetch
        } else {
            delete scope.fetch
        }
        if (hadUseEmulators) {
            scope.__CADDRIVE_USE_EMULATORS__ = prevUseEmulators
        } else {
            delete scope.__CADDRIVE_USE_EMULATORS__
        }
        if (hadConfig) {
            scope.__CADDRIVE_FIREBASE_CONFIG__ = prevConfig
        } else {
            delete scope.__CADDRIVE_FIREBASE_CONFIG__
        }
    }

    try {
        const res = fn()
        if (res && typeof (res as Promise<void>).then === 'function') {
            return (res as Promise<void>).finally(restore)
        }
        restore()
        return Promise.resolve()
    } catch (error) {
        restore()
        throw error
    }
}

test('isEmulatorsEnabled automatically enables emulators on loopback hosts without query params', async () => {
    for (const hostname of ['localhost', 'LOCALHOST', '127.0.0.1', '[::1]', '::1']) {
        await withMockEnv({ window: { location: { hostname, search: '' } } }, () => {
            assert.equal(isEmulatorsEnabled(), true, `Expected true for ${hostname}`)
        })
    }

    for (const hostname of ['caddrive-dev.web.app', 'caddrive-prod.web.app', 'example.com']) {
        await withMockEnv({ window: { location: { hostname, search: '' } } }, () => {
            assert.equal(isEmulatorsEnabled(), false, `Expected false for ${hostname}`)
        })
    }
})

test('isEmulatorsEnabled supports Node/SSR and __CADDRIVE_USE_EMULATORS__ fallback', async () => {
    await withMockEnv({}, () => {
        assert.equal(isEmulatorsEnabled(), false)
        assert.equal(resolveEmulatorHost(), '127.0.0.1')
    })

    await withMockEnv({ useEmulatorsGlobal: true }, () => {
        assert.equal(isEmulatorsEnabled(), true)
    })

    await withMockEnv({ window: { location: { hostname: 'caddrive-dev.web.app', search: '' } }, useEmulatorsGlobal: true }, () => {
        assert.equal(isEmulatorsEnabled(), true)
    })

    await withMockEnv({ window: { location: { hostname: 'localhost', search: '' } }, useEmulatorsGlobal: false }, () => {
        assert.equal(isEmulatorsEnabled(), false)
    })
})

test('isEmulatorsEnabled enforces precedence: query > localStorage > global > hostname', async () => {
    for (const search of ['?useEmulators=0', '?useEmulators=false', '?useEmulators=FALSE', '?useEmulators=%20false%20']) {
        await withMockEnv({
            window: {
                location: { hostname: 'localhost', search },
                localStorage: { getItem: () => '1' }
            },
            useEmulatorsGlobal: true
        }, () => {
            assert.equal(isEmulatorsEnabled(), false, `Expected query override false for ${search}`)
        })
    }

    for (const search of ['?useEmulators=1', '?useEmulators=true', '?useEmulators=TRUE', '?useEmulators=%20true%20']) {
        await withMockEnv({
            window: {
                location: { hostname: 'caddrive-dev.web.app', search },
                localStorage: { getItem: () => '0' }
            },
            useEmulatorsGlobal: false
        }, () => {
            assert.equal(isEmulatorsEnabled(), true, `Expected query override true for ${search}`)
        })
    }

    await withMockEnv({
        window: {
            location: { hostname: 'localhost', search: '?useEmulators=invalid' },
            localStorage: { getItem: key => key === 'caddrive_use_emulators' ? 'FALSE' : null }
        },
        useEmulatorsGlobal: true
    }, () => {
        assert.equal(isEmulatorsEnabled(), false)
    })

    await withMockEnv({
        window: {
            location: { hostname: 'caddrive-dev.web.app', search: '' },
            localStorage: { getItem: key => key === 'caddrive_use_emulators' ? 'true' : null }
        },
        useEmulatorsGlobal: false
    }, () => {
        assert.equal(isEmulatorsEnabled(), true)
    })
})

test('isEmulatorsEnabled handles throwing or missing localStorage safely', async () => {
    await withMockEnv({
        window: {
            location: { hostname: 'localhost', search: '' },
            localStorage: {
                getItem: () => {
                    throw new Error('SecurityError: storage disabled')
                }
            }
        }
    }, () => {
        assert.equal(isEmulatorsEnabled(), true)
    })
})

test('resolveEmulatorHost, buildStorageMediaUrl, and getFunctionsEndpoint normalize host and endpoints', async () => {
    await withMockEnv({ window: { location: { hostname: 'LOCALHOST', search: '' } } }, () => {
        assert.equal(resolveEmulatorHost(), 'localhost')
        assert.equal(
            buildStorageMediaUrl('ldraw-library/assets/ldconfig.ldr', makeRuntime(true)),
            'http://localhost:9199/v0/b/caddrive-dev.firebasestorage.app/o/ldraw-library%2Fassets%2Fldconfig.ldr?alt=media'
        )
        assert.equal(
            getFunctionsEndpoint('requestEmailOtp', makeRuntime(true)),
            'http://localhost:5001/caddrive-dev/europe-west3/requestEmailOtp'
        )
    })

    for (const hostname of ['127.0.0.1', '[::1]', '::1']) {
        await withMockEnv({ window: { location: { hostname, search: '' } } }, () => {
            assert.equal(resolveEmulatorHost(), '127.0.0.1')
            assert.equal(
                buildStorageMediaUrl('uploads/a.png', makeRuntime(true)),
                'http://127.0.0.1:9199/v0/b/caddrive-dev.firebasestorage.app/o/uploads%2Fa.png?alt=media'
            )
            assert.equal(
                getFunctionsEndpoint('verifyEmailOtp', makeRuntime(true)),
                'http://127.0.0.1:5001/caddrive-dev/europe-west3/verifyEmailOtp'
            )
        })
    }

    await withMockEnv({ window: { location: { hostname: 'localhost', search: '?useEmulators=0' } } }, () => {
        assert.equal(
            buildStorageMediaUrl('uploads/a.png', makeRuntime(false)),
            'https://firebasestorage.googleapis.com/v0/b/caddrive-dev.firebasestorage.app/o/uploads%2Fa.png?alt=media'
        )
        assert.equal(
            getFunctionsEndpoint('requestEmailOtp', makeRuntime(false)),
            'https://europe-west3-caddrive-dev.cloudfunctions.net/requestEmailOtp'
        )
    })
})

test('resolveFirebaseConfig ignores HTML fallback from dev server and uses Hosting init.json when JSON', async () => {
    let jsonCalled = false
    await withMockEnv({
        window: { location: { hostname: 'localhost', search: '' } },
        fetch: (async () => ({
            ok: true,
            headers: { get: (name: string) => name.toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : null },
            json: async () => {
                jsonCalled = true
                return {}
            }
        })) as unknown as typeof fetch
    }, async () => {
        const config = await resolveFirebaseConfig()
        assert.equal(jsonCalled, false)
        assert.equal(config.projectId, 'caddrive-dev')
    })

    await withMockEnv({
        window: { location: { hostname: 'caddrive-prod.web.app', search: '' } },
        fetch: (async () => ({
            ok: false,
            headers: { get: (): string | null => null },
            json: async (): Promise<Record<string, unknown>> => ({})
        })) as unknown as typeof fetch
    }, async () => {
        const config = await resolveFirebaseConfig()
        assert.equal(config.projectId, 'caddrive-prod')
    })

    await withMockEnv({
        window: { location: { hostname: '127.0.0.1', search: '' } },
        fetch: (async () => ({
            ok: true,
            headers: { get: (name: string) => name.toLowerCase() === 'content-type' ? 'application/json; charset=utf-8' : null },
            json: async () => ({ projectId: 'caddrive-custom', apiKey: 'custom-key', storageBucket: 'caddrive-custom.firebasestorage.app' })
        })) as unknown as typeof fetch
    }, async () => {
        const config = await resolveFirebaseConfig()
        assert.equal(config.projectId, 'caddrive-custom')
    })
})