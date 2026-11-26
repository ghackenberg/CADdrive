import { runWorkerTask } from "../worker"

export function parseBRep(content: string): Promise<Uint8Array> {
    return runWorkerTask('brp', content)
}