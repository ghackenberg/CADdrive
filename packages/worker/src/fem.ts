import {
    FemProgressEvent,
    FemSimulationInput,
    FemSimulationResult,
    getTransferableBuffers,
    runFemSimulation
} from 'productboard-fem'

export interface FemWorkerRunRequest {
    id: number
    type: 'runFem'
    input: FemSimulationInput
}

export type FemWorkerResponse =
    | {
        id: number
        type: 'progress'
        event: FemProgressEvent
    }
    | {
        id: number
        type: 'result'
        result: FemSimulationResult
    }
    | {
        id: number
        type: 'error'
        error: string
    }

function collectTransferables(result: FemSimulationResult): ArrayBuffer[] {
    const unique = new Set<ArrayBuffer>()
    for (const buf of getTransferableBuffers(result)) {
        if (buf instanceof ArrayBuffer) {
            unique.add(buf)
        }
    }
    if (result.fields.displacements.buffer instanceof ArrayBuffer) {
        unique.add(result.fields.displacements.buffer)
    }
    if (result.fields.vonMisesNodeMpa.buffer instanceof ArrayBuffer) {
        unique.add(result.fields.vonMisesNodeMpa.buffer)
    }
    if (result.fields.nodalReactions.buffer instanceof ArrayBuffer) {
        unique.add(result.fields.nodalReactions.buffer)
    }
    return Array.from(unique)
}

function sendResponse(message: FemWorkerResponse, transfer?: ArrayBuffer[]) {
    if (transfer && transfer.length > 0) {
        postMessage(message, transfer)
        return
    }
    postMessage(message)
}

addEventListener('message', (message: MessageEvent<unknown>) => {
    const payload = message.data
    if (!payload || typeof payload !== 'object' || !('id' in payload) || !('type' in payload)) {
        return
    }

    const candidate = payload as Partial<FemWorkerRunRequest>
    if (typeof candidate.id !== 'number') {
        return
    }

    const requestId = candidate.id
    if (candidate.type !== 'runFem') {
        sendResponse({
            id: requestId,
            type: 'error',
            error: `Unsupported FEM worker job type: ${String(candidate.type)}`
        })
        return
    }

    if (!candidate.input || typeof candidate.input !== 'object') {
        sendResponse({
            id: requestId,
            type: 'error',
            error: 'Missing FEM simulation input'
        })
        return
    }

    try {
        const result = runFemSimulation(candidate.input, {
            onProgress: event => {
                sendResponse({
                    id: requestId,
                    type: 'progress',
                    event
                })
            }
        })
        const transferables = collectTransferables(result)
        sendResponse({
            id: requestId,
            type: 'result',
            result
        }, transferables)
    } catch (err) {
        sendResponse({
            id: requestId,
            type: 'error',
            error: err instanceof Error ? err.message : String(err)
        })
    }
})
