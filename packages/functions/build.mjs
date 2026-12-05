import { mkdirSync } from 'fs'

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
        'mjml'
    ]
})
