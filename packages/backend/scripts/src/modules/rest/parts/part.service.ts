import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "fs"
import { dirname, join } from "path"

import { Injectable, InternalServerErrorException, NotFoundException, StreamableFile } from "@nestjs/common"

import axios from 'axios'
import { Entry, fromBuffer } from 'yauzl'

import { renderLDraw } from "../../../functions/render"

@Injectable()
export class PartService {

    private readonly URL = 'https://library.ldraw.org/library/updates/complete.zip'

    private readonly ASSETS = 'assets'
    private readonly LDRAW = join(this.ASSETS, 'ldraw')

    private readonly paths: {[name: string]: string} = {}
    private readonly lowerPaths: {[name: string]: string} = {}
    private readonly pendingRenders = new Map<string, Promise<void>>()

    constructor() {
        this.prepare().then(() => this.index(this.LDRAW))
    }

    private async prepare(): Promise<void> {
        return new Promise<void>(resolve => {
            console.log(new Date(), 'Checking LDraw')
            if (!existsSync(this.LDRAW)) {
                console.log(new Date(), 'Downloading LDraw')
                axios.get(this.URL, { responseType: 'arraybuffer' }).then(response => {
                    console.log(new Date(), 'Unzipping LDraw')
                    fromBuffer(response.data as Buffer, { lazyEntries: true }, (error, file) => {
                        if (error) {
                            console.error(error)
                        } else {
                            file.on('entry', (entry: Entry)  => {
                                console.log(new Date(), `Creating ${join(this.ASSETS, entry.fileName)}`)
                                if (/\/$/.test(entry.fileName)) {
                                    file.readEntry()
                                } else {
                                    file.openReadStream(entry, (error, istream) => {
                                        if (error) {
                                            console.error(error)
                                        } else {
                                            // Create directories (if necessary)
                                            const path = join(this.ASSETS, dirname(entry.fileName))
                                            if (!existsSync(path)) {
                                                mkdirSync(path, { recursive: true })
                                            }
                                            // Create file
                                            const ostream = createWriteStream(join(this.ASSETS, entry.fileName), { flags: 'w' })
                                            istream.on('end', () => {
                                                file.readEntry()
                                            })
                                            istream.pipe(ostream)
                                        }
                                    })
                                }
                            })
                            file.on('end', () => {
                                resolve()
                            })
                            file.readEntry()
                        }
                    })
                }).catch(error => {
                    console.error(error)
                })
            } else {
                resolve()
            }
        })
    }

    private index(parent: string) {
        console.log(new Date(), `Indexing ${parent}`)
        for (const name of readdirSync(parent)) {
            const child = join(parent, name)
            if (statSync(child).isDirectory()) {
                this.index(child)
            } else {
                const lower = name.toLowerCase()
                if (!(name in this.paths) || child.length < this.paths[name].length) {
                    this.paths[name] = child
                    this.lowerPaths[lower] = child
                }
            }
        }
    }

    private resolvePartPath(name: string): string | undefined {
        return this.paths[name] ?? this.lowerPaths[name.toLowerCase()]
    }

    public async getPart(name: string): Promise<StreamableFile> {
        let resolvedPath = this.resolvePartPath(name)
        if (!resolvedPath && name.endsWith('.png')) {
            const partName = name.replace(/\.png$/i, '.dat')
            const partPath = this.resolvePartPath(partName)
            if (partPath) {
                let renderPromise = this.pendingRenders.get(name)
                if (!renderPromise) {
                    renderPromise = (async () => {
                        try {
                            console.log(new Date(), `Rendering ${partName}`)
                            const partData = readFileSync(partPath, 'utf-8')
                            const imagePath = partPath.replace(/\.dat$/i, '.png')
                            const imageData = await renderLDraw(partData, 512, 512)
                            await imageData.writeAsync(imagePath)
                            this.paths[name] = imagePath
                            this.lowerPaths[name.toLowerCase()] = imagePath
                        } finally {
                            this.pendingRenders.delete(name)
                        }
                    })()
                    this.pendingRenders.set(name, renderPromise)
                }
                try {
                    await renderPromise
                } catch (error) {
                    console.error(new Date(), `Failed to render part ${name}:`, error)
                    throw new InternalServerErrorException('Failed to render part image')
                }
                resolvedPath = this.resolvePartPath(name)
            }
        }
        if (resolvedPath && existsSync(resolvedPath)) {
            const stream = createReadStream(resolvedPath)
            if (name.endsWith('.png')) {
                return new StreamableFile(stream, { type: 'image/png', disposition: 'inline' })
            } else {
                return new StreamableFile(stream)
            }
        }
        throw new NotFoundException()
    }

}