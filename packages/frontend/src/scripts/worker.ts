export const worker = new Worker('/scripts/worker/main.js')

export type WorkerJobType = 'brp' | 'stp'

interface WorkerResponse {
    id?: number
    data?: Uint8Array
    error?: string
}

let nextRequestId = 1
let queueTail: Promise<void> = Promise.resolve()

function executeSingleJob(type: WorkerJobType, content: string): Promise<Uint8Array> {
    const id = nextRequestId++
    return new Promise<Uint8Array>((resolve, reject) => {
        function cleanup() {
            worker.removeEventListener('message', handleMessage)
            worker.removeEventListener('messageerror', handleMessageError)
            worker.removeEventListener('error', handleError)
        }
        function handleMessage(message: MessageEvent) {
            const payload = message.data as WorkerResponse | Uint8Array
            if (payload && typeof payload === 'object' && !(payload instanceof Uint8Array) && 'id' in payload) {
                if (payload.id !== id) {
                    return
                }
                cleanup()
                if (payload.error) {
                    reject(new Error(payload.error))
                } else if (payload.data instanceof Uint8Array) {
                    resolve(payload.data)
                } else {
                    reject(new Error(`Return message data type unexpected: ${String(payload.data)}`))
                }
                return
            }
            cleanup()
            if (payload instanceof Uint8Array) {
                resolve(payload)
            } else {
                reject(new Error(`Return message data type unexpected: ${String(payload)}`))
            }
        }
        function handleMessageError(message: MessageEvent) {
            cleanup()
            reject(message)
        }
        function handleError(error: ErrorEvent) {
            cleanup()
            reject(error)
        }

        worker.addEventListener('message', handleMessage)
        worker.addEventListener('messageerror', handleMessageError)
        worker.addEventListener('error', handleError)
        worker.postMessage({ id, type, content })
    })
}

export function runWorkerTask(type: WorkerJobType, content: string): Promise<Uint8Array> {
    const run = queueTail.then(() => executeSingleJob(type, content))
    queueTail = run.then(() => undefined, () => undefined)
    return run
}
