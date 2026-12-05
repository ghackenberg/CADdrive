import { BlobReader, FileEntry, TextWriter, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js'
import { BufferGeometry, Color, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three'
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader'

const GLTF = new GLTFLoader()

export class FreeCADDocument {
    public label: string
    public objects: {[name: string]: FreeCADObject} = {}
}

export class FreeCADPlacement {
    constructor(public position: Vector3, public axis: Vector3, public angle: number) {

    }
}

export class FreeCADObject {
    public parents: { property: string, object: FreeCADObject }[] = []

    public subtractions: FreeCADObject[]
    public shapes: FreeCADObject[]
    public filter: FreeCADObject[]
    public group: FreeCADObject[]
    public origin_features: FreeCADObject[]

    public origin: FreeCADObject
    public mesh: FreeCADObject
    public tool: FreeCADObject
    public profile: FreeCADObject
    public base: FreeCADObject
    public shape: FreeCADObject

    public placement: FreeCADPlacement

    public label: string
    public diffuse: string
    public visibility: boolean

    public brep: string

    constructor(public name: string, public type: string) {}

    isVisible() {
        if (this.brep) {
            return this.visibility === undefined || this.visibility
        } else {
            for (const child of this.group || []) {
                if (child.isVisible()) {
                    return true
                }
            }
            return false
        }
    }
}

export async function parseFreeCADModel(data: ReadableStream | BlobReader, brep2Glb: (content: string) => Promise<Uint8Array>) {
    // Data stuctures
    const colors: {[name: string]: MeshStandardMaterial[]} = {}
    const breps: {[name: string]: FileEntry} = {}
    // Main document
    let doc: FreeCADDocument
    let guiDoc: Document
    // Read ZIP file
    const reader = new ZipReader(data)
    const entries = await reader.getEntries()
    for (const entry of entries) {
        if (entry.directory) {
            continue
        }
        const fileEntry = entry as FileEntry
        if (fileEntry.filename == 'Document.xml') {
            // Read document
            const writer = new TextWriter()
            const content = await fileEntry.getData(writer)
            const parser = new DOMParser()
            const document = parser.parseFromString(content, 'application/xml')
            doc = parseFCStdDocument(document)
        } else if (fileEntry.filename == 'GuiDocument.xml') {
            // Read GUI document
            const writer = new TextWriter()
            const content = await fileEntry.getData(writer)
            const parser = new DOMParser()
            guiDoc = parser.parseFromString(content, 'application/xml')
        } else if (fileEntry.filename.startsWith('DiffuseColor')) {
            // Read color specification
            const writer = new Uint8ArrayWriter()
            const content = await fileEntry.getData(writer)
            colors[fileEntry.filename] = []
            for (let i = 1; i < content.length / 4; i++) {
                const a = content[i * 4 + 0]
                const b = content[i * 4 + 1]
                const g = content[i * 4 + 2]
                const r = content[i * 4 + 3]
                //console.log(entry.filename, r, g, b, a)
                const color = new Color(r / 255, g / 255, b / 255)
                const material = new MeshStandardMaterial({ color, opacity: a / 255 })
                colors[fileEntry.filename].push(material)
            }
        } else if (fileEntry.filename.endsWith('.brp')) {
            // Remember brep entry
            breps[fileEntry.filename] = fileEntry
        }
    }
    await reader.close()
    // Parse gui document
    if (guiDoc) {
        parseFCStdGuiDocument(guiDoc, doc)
    }
    // Delete objects with parents
    for (const object of Object.values(doc.objects)) {
        if (object.parents.length > 0) {
            delete doc.objects[object.name]
        }
    }
    // Convert to THREEJS
    const model = new Group()
    model.name = doc.label
    model.rotateX(-Math.PI / 2)
    for (const obj of Object.values(doc.objects)) {
        if (obj.isVisible()) {
            model.add(await convertFCObject(obj, colors, breps, brep2Glb))
        }
    }
    return model
}

function parseFCStdDocument(data: Document) {
    const doc = new FreeCADDocument()
    
    parseFCStdDocumentProperties(data, doc)
    parseFCStdDocumentObjects(data, doc)
    parseFCStdDocumentObjectData(data, doc)

    return doc
}

function parseFCStdDocumentProperties(data: Document, doc: FreeCADDocument) {
    const properties = data.getElementsByTagName('Properties')[0]

    // Parse properties
    const property_list = properties.getElementsByTagName('Property')

    for (let i = 0; i < property_list.length; i++) {
        const property = property_list.item(i)

        parseFCStdDocumentProperty(property, doc)
    }
}

function parseFCStdDocumentProperty(data: Element, doc: FreeCADDocument) {
    const name = data.getAttribute('name')

    if (name == 'Label') {
        const child = data.getElementsByTagName('String')[0]
        doc.label = child.getAttribute('value')
    }
}

function parseFCStdDocumentObjects(data: Document, doc: FreeCADDocument) {
    const objects = data.getElementsByTagName('Objects')[0]

    // Parse objects
    const object_list = objects.getElementsByTagName('Object')

    for (let i = 0; i < object_list.length; i++) {
        const object = object_list.item(i)
        const object_name = object.getAttribute('name')
        const object_type = object.getAttribute('type')

        doc.objects[object_name] = new FreeCADObject(object_name, object_type)
    }
}

function parseFCStdDocumentObjectData(data: Document, doc: FreeCADDocument) {
    const objectdata = data.getElementsByTagName('ObjectData')[0]
    const object_list = objectdata.getElementsByTagName('Object')

    for (let i = 0; i < object_list.length; i++) {
        const object = object_list.item(i)
        const object_name = object.getAttribute('name')

        const properties = object.getElementsByTagName('Properties')[0]
        const property_list = properties.getElementsByTagName('Property')

        for (let j = 0; j < property_list.length; j++) {
            const property = property_list.item(j)

            parseFCStdDocumentObjectProperty(property, doc.objects[object_name], doc)
        }
    }
}

function parseFCStdDocumentObjectProperty(data: Element, obj: FreeCADObject, doc: FreeCADDocument) {
    const name = data.getAttribute('name')
    const type = data.getAttribute('type')
    try {
        if (name == 'Label') {
            const child = data.getElementsByTagName('String')[0]
            obj.label = child.getAttribute('value')
        } else if (name == 'Visibility') {
            const child = data.getElementsByTagName('Bool')[0]
            obj.visibility = (child.getAttribute('value') == 'true')
        } else if (name == 'Placement') {
            const child = data.getElementsByTagName('PropertyPlacement')[0]
            const px = Number.parseFloat(child.getAttribute('Px'))
            const py = Number.parseFloat(child.getAttribute('Py'))
            const pz = Number.parseFloat(child.getAttribute('Pz'))
            const ox = Number.parseFloat(child.getAttribute('Ox'))
            const oy = Number.parseFloat(child.getAttribute('Oy'))
            const oz = Number.parseFloat(child.getAttribute('Oz'))
            const a = Number.parseFloat(child.getAttribute('A'))
            const position = new Vector3(px, py, pz)
            const axis = new Vector3(ox, oy, oz)
            //console.log(matrix)
            obj.placement = new FreeCADPlacement(position, axis, a)
        } else if (name == 'Shape') {
            if (type == 'Part::PropertyPartShape') {
                const child = data.getElementsByTagName('Part')[0]
                obj.brep = child.getAttribute('file')
            } else if (type == 'App::PropertyLink') {
                const child = data.getElementsByTagName('LinkSub')[0]
                const other = doc.objects[child.getAttribute('value')]
                if (other) {
                    obj.shape = other
                    other.parents.push({ property: name, object: obj })
                }
            } else {
                console.log(name, type, data)
            }
        } else if (name == 'Profile') {
            if (type == 'App::PropertyLinkSub') {
                const child = data.getElementsByTagName('LinkSub')[0]
                const other = doc.objects[child.getAttribute('value')]
                if (other) {
                    obj.profile = other
                    other.parents.push({ property: name, object: obj })
                }
            } else {
                console.log(name, type, data)
            }
        } else if (name == 'Base') {
            if (type == 'App::PropertyLink') {
                const child = data.getElementsByTagName('Link')[0]
                const other = doc.objects[child.getAttribute('value')]
                if (other) {
                    obj.base = other
                    other.parents.push({ property: name, object: obj })
                }
            } else {
                console.log(name, type, data)
            }
        } else if (name == 'Tool') {
            const child = data.getElementsByTagName('Link')[0]
            const other = doc.objects[child.getAttribute('value')]
            if (other) {
                obj.tool = other
                other.parents.push({ property: name, object: obj })
            }
        } else if (name == 'Mesh') {
            const child = data.getElementsByTagName('Link')[0]
            const other = doc.objects[child.getAttribute('value')]
            if (other) {
                obj.mesh = other
                other.parents.push({ property: name, object: obj })
            }
        } else if (name == 'Origin') {
            const child = data.getElementsByTagName('Link')[0]
            const other = doc.objects[child.getAttribute('value')]
            if (other) {
                obj.origin = other
                other.parents.push({ property: name, object: obj })
            }
        } else if (name == 'Group') {
            obj.group = []
            const child = data.getElementsByTagName('LinkList')[0]
            const grandchild = child.getElementsByTagName('Link')
            for (let i = 0; i < grandchild.length; i++) {
                const other = doc.objects[grandchild.item(i).getAttribute('value')]
                obj.group.push(other)
                other.parents.push({ property: name, object: obj })
            }
        } else if (name == 'Subtractions') {
            obj.subtractions = []
            const child = data.getElementsByTagName('LinkList')[0]
            const grandchild = child.getElementsByTagName('Link')
            for (let i = 0; i < grandchild.length; i++) {
                const other = doc.objects[grandchild.item(i).getAttribute('value')]
                obj.subtractions.push(other)
                other.parents.push({ property: name, object: obj })
            }
        } else if (name == 'Shapes') {
            obj.shapes = []
            const child = data.getElementsByTagName('LinkList')[0]
            const grandchild = child.getElementsByTagName('Link')
            for (let i = 0; i < grandchild.length; i++) {
                const other = doc.objects[grandchild.item(i).getAttribute('value')]
                obj.shapes.push(other)
                other.parents.push({ property: name, object: obj })
            }
        } else if (name == 'Filter') {
            obj.filter = []
            const child = data.getElementsByTagName('LinkList')[0]
            const grandchild = child.getElementsByTagName('Link')
            for (let i = 0; i < grandchild.length; i++) {
                const other = doc.objects[grandchild.item(i).getAttribute('value')]
                obj.filter.push(other)
                other.parents.push({ property: name, object: obj })
            }
        } else if (name == 'OriginFeatures') {
            obj.origin_features = []
            const child = data.getElementsByTagName('LinkList')[0]
            const grandchild = child.getElementsByTagName('Link')
            for (let i = 0; i < grandchild.length; i++) {
                const other = doc.objects[grandchild.item(i).getAttribute('value')]
                obj.origin_features.push(other)
                other.parents.push({ property: name, object: obj })
            }
        }
    } catch (e) {
        console.log(name, type, data)
    }
}

function parseFCStdGuiDocument(data: Document, doc: FreeCADDocument) {
    const gui = data.documentElement
    const vpd = gui.getElementsByTagName('ViewProviderData')[0]
    const vp_list = vpd.getElementsByTagName('ViewProvider')

    for (let i = 0; i < vp_list.length; i++) {
        const vp = vp_list.item(i)
        const vp_name = vp.getAttribute('name')

        const props = vp.getElementsByTagName('Properties')[0]
        const prop_list = props.getElementsByTagName('Property')

        for (let j = 0; j < prop_list.length; j++) {
            const prop = prop_list.item(j)
            const prop_name = prop.getAttribute('name')

            if (prop_name == 'DiffuseColor') {
                const colorlist = prop.getElementsByTagName('ColorList')[0]
                const colorlist_file = colorlist.getAttribute('file')

                doc.objects[vp_name].diffuse = colorlist_file
            }
        }
    }
}

async function convertFCObject(obj: FreeCADObject, colors: {[name: string]: MeshStandardMaterial[]}, breps: {[name: string]: FileEntry}, brep2Glb: (content: string) => Promise<Uint8Array>) {
    const container = new Group()
    container.name = obj.label
    if (obj.placement) {
        if (obj.type == 'App::Part') {
            container.rotateOnAxis(obj.placement.axis, obj.placement.angle)
            container.position.copy(obj.placement.position)
            console.log(container.matrix)
        }
    }
    if (obj.brep) {
        try {
            const file = obj.brep
            // Parse brep
            const entry = breps[file]
            const writer = new TextWriter()
            const content = await entry.getData(writer)
            //console.log('Converting', file)
            const data = await brep2Glb(content)
            const gltf = await new Promise<GLTF>((resolve, reject) => {
                GLTF.parse(data.slice().buffer, undefined, resolve, reject)
            })
            // Post-process scene objects
            const fallbackMaterial = new MeshStandardMaterial({ color: 0xcccccc })
            const material = (obj.diffuse && colors[obj.diffuse]?.[0]) || fallbackMaterial
            postProcess(gltf.scene, material)
            // Add scene objects
            container.add(gltf.scene)
        } catch (e) {
            console.log(e)
        }
    } else if (obj.group) {
        for (const child of obj.group) {
            if (child.isVisible()) {
                container.add(await convertFCObject(child, colors, breps, brep2Glb))
            }
        }
    }
    return container
}

function postProcess(object: Object3D, material: MeshStandardMaterial) {
    object.name = undefined

    for (const child of [...object.children]) {
        postProcess(child, material)
    }

    if (object instanceof Mesh) {
        object.material = material

        const geometry = object.geometry as BufferGeometry

        const edge_geometry = new EdgesGeometry(geometry.clone(), 45)
        const edge_material = new LineBasicMaterial({ color: 'black' })

        const lines = new LineSegments(edge_geometry, edge_material)
        lines.position.copy(object.position)
        lines.rotation.copy(object.rotation)
        lines.scale.copy(object.scale)

        object.parent.add(lines)
    }
}