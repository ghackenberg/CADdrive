import { FirebaseApp, FirebaseOptions, getApp, getApps, initializeApp } from 'firebase/app'
import { Auth, connectAuthEmulator, getAuth } from 'firebase/auth'
import { Firestore, connectFirestoreEmulator, getFirestore } from 'firebase/firestore'
import { Functions, connectFunctionsEmulator, getFunctions } from 'firebase/functions'
import { FirebaseStorage, connectStorageEmulator, getStorage } from 'firebase/storage'

export const FIREBASE_FUNCTIONS_REGION = 'europe-west3'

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

export function isEmulatorsEnabled(): boolean {
    if (typeof window === 'undefined') {
        return Boolean((globalThis as { __CADDRIVE_USE_EMULATORS__?: boolean }).__CADDRIVE_USE_EMULATORS__)
    }
    const params = new URLSearchParams(window.location.search)
    const queryFlag = params.get('useEmulators')
    if (queryFlag === '1' || queryFlag === 'true') {
        return true
    }
    if (queryFlag === '0' || queryFlag === 'false') {
        return false
    }
    const stored = window.localStorage.getItem('caddrive_use_emulators')
    if (stored === '1') {
        return true
    }
    if (stored === '0') {
        return false
    }
    const scope = globalThis as { __CADDRIVE_USE_EMULATORS__?: boolean }
    if (typeof scope.__CADDRIVE_USE_EMULATORS__ === 'boolean') {
        return scope.__CADDRIVE_USE_EMULATORS__
    }
    return window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
}

async function resolveFirebaseConfig(): Promise<FirebaseOptions> {
    const explicit = getGlobalConfig()
    if (explicit && explicit.projectId) {
        return explicit
    }
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
        try {
            const response = await fetch('/__/firebase/init.json', { cache: 'no-store' })
            if (response.ok) {
                const json = (await response.json()) as FirebaseOptions
                if (json && json.projectId && json.apiKey) {
                    return json
                }
            }
        } catch {
            // Fall back to static project configuration below
        }
        const host = window.location.hostname.toLowerCase()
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
                const host = typeof window !== 'undefined' && window.location.hostname === 'localhost' ? 'localhost' : '127.0.0.1'
                connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true })
                connectFirestoreEmulator(db, host, 8080)
                connectStorageEmulator(storage, host, 9199)
                connectFunctionsEmulator(functions, host, 5001)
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
        const host = typeof window !== 'undefined' && window.location.hostname === 'localhost' ? 'localhost' : '127.0.0.1'
        return `http://${host}:9199/v0/b/${bucket}/o/${encoded}?alt=media`
    }
    return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encoded}?alt=media`
}

export function getFunctionsEndpoint(functionName: string, runtime: FirebaseRuntime): string {
    const projectId = runtime.config.projectId || 'caddrive-dev'
    if (runtime.useEmulators) {
        const host = typeof window !== 'undefined' && window.location.hostname === 'localhost' ? 'localhost' : '127.0.0.1'
        return `http://${host}:5001/${projectId}/${FIREBASE_FUNCTIONS_REGION}/${functionName}`
    }
    return `https://${FIREBASE_FUNCTIONS_REGION}-${projectId}.cloudfunctions.net/${functionName}`
}
