import { FirebaseApp, FirebaseOptions, getApp, getApps, initializeApp } from 'firebase/app'
import { Auth, connectAuthEmulator, getAuth } from 'firebase/auth'
import { Firestore, connectFirestoreEmulator, getFirestore } from 'firebase/firestore'
import { Functions, connectFunctionsEmulator, getFunctions } from 'firebase/functions'
import { FirebaseStorage, connectStorageEmulator, getStorage } from 'firebase/storage'

export const FIREBASE_FUNCTIONS_REGION = 'europe-west3'

const EMULATOR_FLAG_STORAGE_KEY = 'caddrive_use_emulators'

const EMULATOR_PORTS = {
    auth: 9099,
    firestore: 8080,
    storage: 9199,
    functions: 5001
} as const

const DEV_FIREBASE_CONFIG: FirebaseOptions = {
    apiKey: 'AIzaSyB7sc1lSdThqghCHcblndnb1fRZODgt8PM',
    projectId: 'caddrive-dev',
    appId: '1:560821046451:web:cbe6106fb742516b4f74c6',
    storageBucket: 'caddrive-dev.firebasestorage.app',
    authDomain: 'caddrive-dev.firebaseapp.com',
    messagingSenderId: '560821046451'
}

const PROD_FIREBASE_CONFIG: FirebaseOptions = {
    apiKey: 'AIzaSyCJMDwHwoG3Fo-KFsu8iLy8SNdkjX12q2E',
    projectId: 'caddrive-prod',
    appId: '1:563819346042:web:a38910fdd940740ddfa3c3',
    storageBucket: 'caddrive-prod.firebasestorage.app',
    authDomain: 'caddrive-prod.firebaseapp.com',
    messagingSenderId: '563819346042'
}

export interface FirebaseRuntime {
    app: FirebaseApp
    auth: Auth
    db: Firestore
    storage: FirebaseStorage
    functions: Functions
    config: FirebaseOptions
    useEmulators: boolean
}

let runtimePromise: Promise<FirebaseRuntime> | null = null
let runtimeInstance: FirebaseRuntime | null = null

function getGlobalConfig(): FirebaseOptions | undefined {
    const scope = globalThis as { __CADDRIVE_FIREBASE_CONFIG__?: FirebaseOptions }
    return scope.__CADDRIVE_FIREBASE_CONFIG__
}

function parseEmulatorFlag(value: string | null | undefined): boolean | null {
    if (typeof value !== 'string') {
        return null
    }
    const normalized = value.trim().toLowerCase()
    if (normalized === '1' || normalized === 'true') {
        return true
    }
    if (normalized === '0' || normalized === 'false') {
        return false
    }
    return null
}

function isLoopbackHostname(hostname: string | null | undefined): boolean {
    if (!hostname) {
        return false
    }
    const normalized = hostname.trim().toLowerCase()
    return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '[::1]' || normalized === '::1'
}

function readStoredEmulatorFlag(storage: { getItem?(key: string): string | null } | undefined): boolean | null {
    try {
        return parseEmulatorFlag(storage?.getItem?.(EMULATOR_FLAG_STORAGE_KEY))
    } catch {
        // Ignore unavailable or restricted storage in sandboxed environments
        return null
    }
}

function writeSessionEmulatorFlag(enabled: boolean): void {
    try {
        window.sessionStorage?.setItem?.(EMULATOR_FLAG_STORAGE_KEY, enabled ? '1' : '0')
    } catch {
        // Ignore unavailable or restricted sessionStorage in sandboxed environments
    }
}

/**
 * Resolves the hostname to use when connecting to local Firebase Emulators.
 * Always returns `'127.0.0.1'` (including when served from `localhost`,
 * IPv6 loopback `[::1]` / `::1`, or Node/SSR) because Firebase emulators
 * bind IPv4 loopback (`127.0.0.1`) and `localhost` can resolve to `::1`.
 */
export function resolveEmulatorHost(): '127.0.0.1' {
    return '127.0.0.1'
}

/**
 * Determines whether CADdrive connects to the local Firebase Emulator Suite.
 *
 * Precedence in browser environments:
 * 1. Query parameter `?useEmulators=1|true|0|false` (case-insensitive; also persisted in `sessionStorage` for the tab)
 * 2. `window.sessionStorage.getItem('caddrive_use_emulators')` (`1|true|0|false`)
 * 3. `window.localStorage.getItem('caddrive_use_emulators')` (`1|true|0|false`)
 * 4. `globalThis.__CADDRIVE_USE_EMULATORS__` (`boolean`)
 * 5. Automatic loopback default (`localhost`, `127.0.0.1`, `[::1]`, `::1` -> `true`)
 *
 * In local dev (`npm run dev` / `npm run dev:local` on `:3002`), start `npm run emulators`
 * unless explicitly overriding against cloud `caddrive-dev` via `?useEmulators=0`.
 */
export function isEmulatorsEnabled(): boolean {
    if (typeof window === 'undefined') {
        return Boolean((globalThis as { __CADDRIVE_USE_EMULATORS__?: boolean }).__CADDRIVE_USE_EMULATORS__)
    }
    const search = window.location?.search
    if (search) {
        const queryFlag = parseEmulatorFlag(new URLSearchParams(search).get('useEmulators'))
        if (queryFlag !== null) {
            writeSessionEmulatorFlag(queryFlag)
            return queryFlag
        }
    }
    const sessionStored = readStoredEmulatorFlag(window.sessionStorage)
    if (sessionStored !== null) {
        return sessionStored
    }
    const localStored = readStoredEmulatorFlag(window.localStorage)
    if (localStored !== null) {
        return localStored
    }
    const scope = globalThis as { __CADDRIVE_USE_EMULATORS__?: boolean }
    if (typeof scope.__CADDRIVE_USE_EMULATORS__ === 'boolean') {
        return scope.__CADDRIVE_USE_EMULATORS__
    }
    return isLoopbackHostname(window.location?.hostname)
}

export async function resolveFirebaseConfig(): Promise<FirebaseOptions> {
    const explicit = getGlobalConfig()
    if (explicit && explicit.projectId) {
        return explicit
    }
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
        try {
            const response = await fetch('/__/firebase/init.json', { cache: 'no-store' })
            const contentType = response.headers?.get?.('content-type') || ''
            // webpack-dev-server historyApiFallback returns text/html for /__/firebase/init.json
            if (response.ok && (!contentType || contentType.toLowerCase().includes('json'))) {
                const json = (await response.json()) as FirebaseOptions
                if (json && json.projectId && json.apiKey) {
                    return json
                }
            }
        } catch {
            // Fall back to static project configuration below
        }
        const host = (window.location?.hostname || '').trim().toLowerCase()
        if (host === 'caddrive-prod.web.app' || host === 'caddrive-prod.firebaseapp.com') {
            return PROD_FIREBASE_CONFIG
        }
    }
    return DEV_FIREBASE_CONFIG
}

export async function ensureFirebase(): Promise<FirebaseRuntime> {
    if (runtimeInstance) {
        return runtimeInstance
    }
    if (!runtimePromise) {
        runtimePromise = (async () => {
            const config = await resolveFirebaseConfig()
            const app = getApps().length > 0 ? getApp() : initializeApp(config)
            const auth = getAuth(app)
            const db = getFirestore(app)
            const storage = getStorage(app)
            const functions = getFunctions(app, FIREBASE_FUNCTIONS_REGION)
            const useEmulators = isEmulatorsEnabled()
            if (useEmulators) {
                const host = resolveEmulatorHost()
                connectAuthEmulator(auth, `http://${host}:${EMULATOR_PORTS.auth}`, { disableWarnings: true })
                connectFirestoreEmulator(db, host, EMULATOR_PORTS.firestore)
                connectStorageEmulator(storage, host, EMULATOR_PORTS.storage)
                connectFunctionsEmulator(functions, host, EMULATOR_PORTS.functions)
            }
            runtimeInstance = { app, auth, db, storage, functions, config, useEmulators }
            return runtimeInstance
        })().catch(error => {
            runtimePromise = null
            throw error
        })
    }
    return runtimePromise
}

export function getFirebaseRuntimeSync(): FirebaseRuntime | null {
    return runtimeInstance
}

export function setFirebaseRuntimeForTesting(runtime: FirebaseRuntime | null): void {
    runtimePromise = null
    runtimeInstance = runtime
}

export function buildStorageMediaUrl(storagePath: string, runtime: FirebaseRuntime): string {
    const bucket = runtime.config.storageBucket || `${runtime.config.projectId}.firebasestorage.app`
    const encoded = encodeURIComponent(storagePath)
    if (runtime.useEmulators) {
        const host = resolveEmulatorHost()
        return `http://${host}:${EMULATOR_PORTS.storage}/v0/b/${bucket}/o/${encoded}?alt=media`
    }
    return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encoded}?alt=media`
}

export function getFunctionsEndpoint(functionName: string, runtime: FirebaseRuntime): string {
    const projectId = runtime.config.projectId || 'caddrive-dev'
    if (runtime.useEmulators) {
        const host = resolveEmulatorHost()
        return `http://${host}:${EMULATOR_PORTS.functions}/${projectId}/${FIREBASE_FUNCTIONS_REGION}/${functionName}`
    }
    return `https://${FIREBASE_FUNCTIONS_REGION}-${projectId}.cloudfunctions.net/${functionName}`
}
