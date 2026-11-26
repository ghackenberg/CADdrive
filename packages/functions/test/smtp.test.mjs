import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'

import {
    DEFAULT_SMTP_FROM,
    DEFAULT_SMTP_HOST,
    DEFAULT_SMTP_PORT,
    DEFAULT_SMTP_SECURE,
    resolveSmtpSettings
} from '../src/smtp-config.ts'

const PKG_DIR = resolve(import.meta.dirname, '..')

function parseEnvFile(fileName) {
    const raw = readFileSync(resolve(PKG_DIR, fileName), 'utf8')
    const out = {}
    for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('#')) {
            continue
        }
        const idx = trimmed.indexOf('=')
        if (idx > 0) {
            out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim()
        }
    }
    return out
}

describe('CADdrive Firebase Functions SMTP configuration', () => {
    it('configures exact production-like SMTP settings in .env.caddrive-dev and .env.caddrive-prod', () => {
        for (const envFile of ['.env.caddrive-dev', '.env.caddrive-prod']) {
            const env = parseEnvFile(envFile)
            assert.equal(env['SMTP_HOST'], 'mentawise.com', `${envFile}: SMTP_HOST`)
            assert.equal(env['SMTP_PORT'], '465', `${envFile}: SMTP_PORT`)
            assert.equal(env['SMTP_SECURE'], 'true', `${envFile}: SMTP_SECURE`)
            assert.equal(env['SMTP_FROM'], 'mail@caddrive.com', `${envFile}: SMTP_FROM`)
            assert.equal(env['SMTP_PASS'], undefined, `${envFile}: SMTP_PASS must stay in Secret Manager`)
        }
    })

    it('resolves exact defaults when params and env vars are unset', () => {
        const settings = resolveSmtpSettings({ env: {} })
        assert.deepEqual(settings, {
            host: DEFAULT_SMTP_HOST,
            port: DEFAULT_SMTP_PORT,
            secure: DEFAULT_SMTP_SECURE,
            from: DEFAULT_SMTP_FROM,
            user: '',
            pass: ''
        })
        assert.equal(settings.host, 'mentawise.com')
        assert.equal(settings.port, 465)
        assert.equal(settings.secure, true)
        assert.equal(settings.from, 'mail@caddrive.com')
    })

    it('resolves Secret Manager credentials and ignores __UNSET__ placeholders', () => {
        const prod = resolveSmtpSettings({
            hostParam: 'mentawise.com',
            portParam: 465,
            secureParam: true,
            fromParam: 'mail@caddrive.com',
            userSecret: 'mail@caddrive.com',
            passSecret: 'super-secret',
            env: {}
        })
        assert.deepEqual(prod, {
            host: 'mentawise.com',
            port: 465,
            secure: true,
            from: 'mail@caddrive.com',
            user: 'mail@caddrive.com',
            pass: 'super-secret'
        })

        const unset = resolveSmtpSettings({
            userSecret: '__UNSET__',
            passSecret: '__UNSET__',
            env: {}
        })
        assert.equal(unset.user, '')
        assert.equal(unset.pass, '')
    })

    it('disables secret credentials in Functions emulator unless SMTP_USER env is set', () => {
        const emuNoSecret = resolveSmtpSettings({
            userSecret: 'mail@caddrive.com',
            passSecret: 'secret',
            env: { FUNCTIONS_EMULATOR: 'true' }
        })
        assert.equal(emuNoSecret.user, '')
        assert.equal(emuNoSecret.pass, '')

        const emuWithEnv = resolveSmtpSettings({
            env: {
                FUNCTIONS_EMULATOR: 'true',
                SMTP_USER: 'mail@caddrive.com',
                SMTP_PASS: 'local-pass'
            }
        })
        assert.equal(emuWithEnv.user, 'mail@caddrive.com')
        assert.equal(emuWithEnv.pass, 'local-pass')
    })

    it('respects explicit SMTP_SECURE=false override and strips trailing newlines from secret pass', () => {
        const startTls = resolveSmtpSettings({
            env: { SMTP_PORT: '587', SMTP_SECURE: 'false' }
        })
        assert.equal(startTls.port, 587)
        assert.equal(startTls.secure, false)

        const explicitFalseParam = resolveSmtpSettings({
            portParam: 465,
            secureParam: false,
            env: {}
        })
        assert.equal(explicitFalseParam.secure, false)

        const crlfPass = resolveSmtpSettings({
            userSecret: 'mail@caddrive.com\r\n',
            passSecret: 'super-secret\r\n',
            env: {}
        })
        assert.equal(crlfPass.user, 'mail@caddrive.com')
        assert.equal(crlfPass.pass, 'super-secret')
    })
})
