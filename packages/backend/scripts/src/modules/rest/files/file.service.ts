import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'fs'
import { resolve, sep } from 'path'

import { BadRequestException, ForbiddenException, Injectable, NotFoundException, StreamableFile } from '@nestjs/common'

import { FileREST } from 'productboard-common'

import { packLDrawText } from '../../../functions/pack'

const UPLOADS_ROOT = resolve('./uploads')

export function resolveSafeUploadPath(fileId: string, rootDir = UPLOADS_ROOT): string {
    if (!fileId || fileId.includes('\0') || fileId.includes('/') || fileId.includes('\\') || fileId.includes('..')) {
        throw new BadRequestException('Invalid file identifier')
    }
    const resolvedRoot = resolve(rootDir)
    const targetPath = resolve(resolvedRoot, fileId)
    if (!targetPath.startsWith(`${resolvedRoot}${sep}`)) {
        throw new ForbiddenException('Access denied')
    }
    return targetPath
}

@Injectable()
export class FileService implements FileREST<StreamableFile> {
    async getFile(fileId: string): Promise<StreamableFile> {
        const targetPath = resolveSafeUploadPath(fileId)
        if (fileId.endsWith('-packed.ldr')) {
            if (!existsSync(targetPath)) {
                const baseName = `${fileId.substring(0, fileId.lastIndexOf('-packed.ldr'))}.ldr`
                const originalPath = resolveSafeUploadPath(baseName)
                if (!existsSync(originalPath)) {
                    throw new NotFoundException()
                }
                writeFileSync(targetPath, packLDrawText(readFileSync(originalPath, { encoding: 'utf-8' })))
            }
            const stats = statSync(targetPath)
            return new StreamableFile(createReadStream(targetPath), { length: stats.size })
        } else {
            if (!existsSync(targetPath)) {
                throw new NotFoundException()
            }
            return new StreamableFile(createReadStream(targetPath))
        }
    }
}
