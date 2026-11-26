import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const rootDir = resolve(pkgDir, '..', '..')
const hasEmulators = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_STORAGE_EMULATOR_HOST)

if (hasEmulators) {
    const res = spawnSync(process.execPath, ['--test', 'test/rules.test.mjs', 'test/smtp.test.mjs'], {
        cwd: pkgDir,
        stdio: 'inherit'
    })
    process.exit(res.status ?? 1)
}

const innerCmd = 'node --test packages/functions/test/rules.test.mjs packages/functions/test/smtp.test.mjs'
const res = process.platform === 'win32'
    ? spawnSync(`firebase emulators:exec --only firestore,storage "${innerCmd}"`, {
        cwd: rootDir,
        stdio: 'inherit',
        shell: true
    })
    : spawnSync('firebase', ['emulators:exec', '--only', 'firestore,storage', innerCmd], {
        cwd: rootDir,
        stdio: 'inherit'
    })
process.exit(res.status ?? 1)
