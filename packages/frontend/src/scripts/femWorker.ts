import {
    FemProgressEvent,
    FemSimulationInput,
    FemSimulationResult
} from 'productboard-fem'

const FEM_WORKER_URL = '/scripts/worker/fem.js'

interface FemWorkerProgressMessage {
    id: number
    type: 'progress'
    event: FemProgressEvent
}

interface FemWorkerResultMessage {
    id: number
    type: 'result'
    result: FemSimulationResult
}

interface FemWorkerErrorMessage {
    id: number
    type: 'error'
    error?: string
}

type FemWorkerMessage =
    | FemWorkerProgressMessage
    | FemWorkerResultMessage
    | FemWorkerErrorMessage

export class FemSimulationCancelledError extends Error {
    constructor(message = 'FEM simulation cancelled') {
        super(message)
        this.name = 'FemSimulationCancelledError'
    }
}

export function isFemSimulationCancelledError(error: unknown): error is FemSimulationCancelledError {
    return error instanceof FemSimulationCancelledError
        || (error instanceof Error && error.name === 'FemSimulationCancelledError')
}

let worker: Worker | null = null
let nextRequestId = 1
let activeRequestId = 0
let generation = 0
let queueTail: Promise<void> = Promise.resolve()
let cancelActiveJob: (() => void) | null = null

function ensureWorker(): Worker {
    if (!worker) {
        if (typeof Worker === 'undefined') {
            throw new Error('WebWorker API is not available in this environment')
        }
        worker = new Worker(FEM_WORKER_URL)
    }
    return worker
}

function terminateWorker(): void {
    if (worker) {
        worker.terminate()
        worker = null
    }
}

function executeSingleSimulation(
    input: FemSimulationInput,
    requestGeneration: number,
    onProgress?: (event: FemProgressEvent) => void
): Promise<FemSimulationResult> {
    if (requestGeneration !== generation) {
        return Promise.reject(new FemSimulationCancelledError())
    }

    const id = nextRequestId++
    let currentWorker: Worker
    try {
        currentWorker = ensureWorker()
    } catch (err) {
        return Promise.reject(err instanceof Error ? err : new Error(String(err)))
    }

    activeRequestId = id

    return new Promise<FemSimulationResult>((resolve, reject) => {
        let settled = false

        function cleanup() {
            currentWorker.removeEventListener('message', handleMessage)
            currentWorker.removeEventListener('messageerror', handleMessageError)
            currentWorker.removeEventListener('error', handleError)
            if (activeRequestId === id) {
                activeRequestId = 0
            }
            if (cancelActiveJob === cancelCurrent) {
                cancelActiveJob = null
            }
        }

        function cancelCurrent() {
            if (settled) {
                return
            }
            settled = true
            cleanup()
            reject(new FemSimulationCancelledError())
        }

        function handleMessage(message: MessageEvent<unknown>) {
            if (settled || requestGeneration !== generation || id !== activeRequestId) {
                return
            }
            const payload = message.data as Partial<FemWorkerMessage> | null
            if (!payload || typeof payload !== 'object' || typeof payload.id !== 'number') {
                return
            }
            if (payload.id !== id) {
                return
            }

            if (payload.type === 'progress') {
                if (payload.event && onProgress) {
                    onProgress(payload.event)
                }
                return
            }

            if (payload.type === 'result') {
                settled = true
                cleanup()
                if (payload.result) {
                    resolve(payload.result)
                } else {
                    reject(new Error('FEM worker returned empty result payload'))
                }
                return
            }

            if (payload.type === 'error') {
                settled = true
                cleanup()
                reject(new Error(payload.error || 'FEM simulation failed'))
            }
        }

        function handleMessageError() {
            if (settled) {
                return
            }
            settled = true
            cleanup()
            reject(new Error('FEM worker message deserialization failed'))
        }

        function handleError(error: ErrorEvent) {
            if (settled) {
                return
            }
            settled = true
            cleanup()
            if (worker === currentWorker) {
                terminateWorker()
            }
            reject(new Error(error.message || 'FEM worker execution error'))
        }

        cancelActiveJob = cancelCurrent
        currentWorker.addEventListener('message', handleMessage)
        currentWorker.addEventListener('messageerror', handleMessageError)
        currentWorker.addEventListener('error', handleError)
        currentWorker.postMessage({ id, type: 'runFem', input })
    })
}

export function runFemSimulation(
    input: FemSimulationInput,
    onProgress?: (event: FemProgressEvent) => void
): Promise<FemSimulationResult> {
    const requestGeneration = generation
    const run = queueTail.then(() => executeSingleSimulation(input, requestGeneration, onProgress))
    queueTail = run.then(() => undefined, () => undefined)
    return run
}

export function cancelFemSimulation(): void {
    generation++
    activeRequestId = 0
    const cancel = cancelActiveJob
    cancelActiveJob = null
    if (cancel) {
        cancel()
    }
    terminateWorker()
}
