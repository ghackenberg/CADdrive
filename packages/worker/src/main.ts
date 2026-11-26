import {
    initOpenCascade,
    ocCore,
    ocDataExchangeBase,
    ocDataExchangeExtra,
    ocModelingAlgorithms,
    ocVisualApplication
} from 'opencascade.js'

const OCCT = initOpenCascade({
    libs: [
        ocCore,
        ocModelingAlgorithms,
        ocVisualApplication,
        ocDataExchangeBase,
        ocDataExchangeExtra
    ]
})

OCCT.then(() => console.log('OpenCascade.js initialized!'))

type WorkerJobType = 'brp' | 'stp'

interface WorkerJobRequest {
    id: number
    type: WorkerJobType
    content: string
}

function safeUnlink(occt: Awaited<typeof OCCT>, filePath: string) {
    try {
        occt.FS.unlink(filePath)
    } catch {
        // ignore missing virtual file
    }
}

async function processJob(type: WorkerJobType, content: string): Promise<Uint8Array> {
    const occt = await OCCT
    let stage = 'init'

    const wrapError = (err: unknown): Error => {
        if (err instanceof Error) return new Error(`[${type}:${stage}] ${err.message}`)
        let detail = String(err)
        if (typeof err === 'number') {
            const anyOcct = occt as unknown as {
                Standard_Failure?: { Caught?: () => { GetMessageString?: () => string } }
                HEAPU8?: Uint8Array
                HEAPU32?: Uint32Array
            }
            const parts: string[] = []
            try {
                const caughtMsg = anyOcct.Standard_Failure?.Caught?.()?.GetMessageString?.()
                if (caughtMsg) parts.push(caughtMsg)
            } catch { /* ignore */ }
            try {
                if (anyOcct.HEAPU8 && anyOcct.HEAPU32) {
                    const ptr = err >>> 2
                    const strLen = anyOcct.HEAPU32[ptr + 3]
                    if (strLen > 0 && strLen < 512) {
                        const bytes = anyOcct.HEAPU8.subarray(err + 20, err + 20 + Math.min(strLen, 256))
                        const decoded = new TextDecoder().decode(bytes)
                        if (/^[\x20-\x7E]+$/.test(decoded)) parts.push(decoded)
                    }
                }
            } catch { /* ignore */ }
            if (parts.length > 0) detail = `${detail} (${parts.join(' ; ')})`
        }
        return new Error(`[${type}:${stage}] ${detail}`)
    }

    if (type === 'brp') {
        try {
            stage = 'createDataFile'
            occt.FS.createDataFile('.', 'part.brp', content, true, true, true)
            stage = 'BRepTools.Read_2'
            const shape = new occt.TopoDS_Shape()
            const builder = new occt.BRep_Builder()
            const readProgress = new occt.Message_ProgressRange_1()
            occt.BRepTools.Read_2(shape, './part.brp', builder, readProgress)
            safeUnlink(occt, './part.brp')

            stage = 'XCAFDoc_DocumentTool.ShapeTool'
            const storageformat = new occt.TCollection_ExtendedString_1()
            const doc = new occt.TDocStd_Document(storageformat)
            const shapeTool = occt.XCAFDoc_DocumentTool.ShapeTool(doc.Main()).get()
            stage = 'shapeTool.SetShape'
            shapeTool.SetShape(shapeTool.NewShape(), shape)
            stage = 'BRepMesh_IncrementalMesh_2'
            new occt.BRepMesh_IncrementalMesh_2(shape, 1, false, 1, false)

            stage = 'RWGltf_CafWriter'
            const glbFileName = new occt.TCollection_AsciiString_2('./part.glb')
            const cafWriter = new occt.RWGltf_CafWriter(glbFileName, true)
            const docHandle = new occt.Handle_TDocStd_Document_2(doc)
            const fileInfo = new occt.TColStd_IndexedDataMapOfStringString_1()
            const writeProgress = new occt.Message_ProgressRange_1()
            stage = 'cafWriter.Perform_2'
            cafWriter.Perform_2(docHandle, fileInfo, writeProgress)

            stage = 'FS.readFile'
            const glbFileData = occt.FS.readFile('./part.glb', { encoding: 'binary' })
            safeUnlink(occt, './part.glb')
            return new Uint8Array(glbFileData)
        } catch (err) {
            throw wrapError(err)
        } finally {
            safeUnlink(occt, './part.brp')
            safeUnlink(occt, './part.glb')
        }
    }

    if (type === 'stp') {
        try {
            stage = 'createDataFile'
            occt.FS.createDataFile('.', 'model.stp', content, true, true, true)
            stage = 'STEPCAFControl_Reader.ReadFile'
            const reader = new occt.STEPCAFControl_Reader_1()
            const result = reader.ReadFile('./model.stp')
            safeUnlink(occt, './model.stp')
            if (result != occt.IFSelect_ReturnStatus.IFSelect_RetDone) {
                throw new Error('Could not read STEP file')
            }

            stage = 'STEPCAFControl_Reader.Transfer_1'
            const format = new occt.TCollection_ExtendedString_1()
            const doc = new occt.TDocStd_Document(format)
            const docHandle = new occt.Handle_TDocStd_Document_2(doc)
            const readProgress = new occt.Message_ProgressRange_1()
            reader.Transfer_1(docHandle, readProgress)

            stage = 'BRepMesh_IncrementalMesh_2'
            const builder = new occt.BRep_Builder()
            const compound = new occt.TopoDS_Compound()
            builder.MakeCompound(compound)
            const sequence = new occt.TDF_LabelSequence_1()
            const shapeTool = occt.XCAFDoc_DocumentTool.ShapeTool(doc.Main()).get()
            shapeTool.GetFreeShapes(sequence)
            for (let index = sequence.Lower(); index <= sequence.Upper(); index++) {
                const label = sequence.Value(index)
                const shape = occt.XCAFDoc_ShapeTool.GetShape_2(label)
                if (shape) {
                    builder.Add(compound, shape)
                }
            }
            new occt.BRepMesh_IncrementalMesh_2(compound, 1, false, 1, false)

            stage = 'cafWriter.Perform_2'
            const glbFileName = new occt.TCollection_AsciiString_2('./model.glb')
            const cafWriter = new occt.RWGltf_CafWriter(glbFileName, true)
            const fileInfo = new occt.TColStd_IndexedDataMapOfStringString_1()
            const writeProgress = new occt.Message_ProgressRange_1()
            cafWriter.Perform_2(docHandle, fileInfo, writeProgress)

            stage = 'FS.readFile'
            const glbFileData = occt.FS.readFile('./model.glb', { encoding: 'binary' })
            safeUnlink(occt, './model.glb')
            return new Uint8Array(glbFileData)
        } catch (err) {
            throw wrapError(err)
        } finally {
            safeUnlink(occt, './model.stp')
            safeUnlink(occt, './model.glb')
        }
    }

    throw new Error(`Unsupported worker job type: ${String(type)}`)
}

let legacyType: string | undefined

addEventListener('message', async message => {
    const payload = message.data as unknown
    if (payload && typeof payload === 'object' && 'id' in payload && 'type' in payload && 'content' in payload) {
        const req = payload as WorkerJobRequest
        try {
            const data = await processJob(req.type, req.content)
            postMessage({ id: req.id, data })
        } catch (err) {
            postMessage({ id: req.id, error: err instanceof Error ? err.message : String(err) })
        }
        return
    }

    if (typeof payload !== 'string') {
        throw new Error(`Call message data type unexpected: ${typeof payload}`)
    }

    if (!legacyType) {
        legacyType = payload
        return
    }

    const type = legacyType as WorkerJobType
    legacyType = undefined
    const data = await processJob(type, payload)
    postMessage(data)
})
