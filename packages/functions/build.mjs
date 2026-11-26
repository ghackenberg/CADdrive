import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'fs'
import { join } from 'path'

import { build } from 'esbuild'

mkdirSync('lib', { recursive: true })

await build({
    entryPoints: ['src/index.ts'],
    outfile: 'lib/index.js',
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    sourcemap: true,
    external: [
        'firebase-admin',
        'firebase-admin/*',
        'firebase-functions',
        'firebase-functions/*',
        'nodemailer',
        'nodemailer-mjml',
        'shortid',
        'mjml',
        '@nestjs/*'
    ]
})

// Ensure MJML templates exist inside packages/functions/templates for self-contained Cloud Functions deployment
const destTemplates = join('templates')
const srcTemplates = join('..', 'backend', 'templates')
if (!existsSync(destTemplates) && existsSync(srcTemplates)) {
    mkdirSync(destTemplates, { recursive: true })
    for (const file of readdirSync(srcTemplates)) {
        if (file.endsWith('.mjml')) {
            copyFileSync(join(srcTemplates, file), join(destTemplates, file))
        }
    }
}
