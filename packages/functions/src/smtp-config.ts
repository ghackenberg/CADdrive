export interface SmtpEnvInput {
    hostParam?: string
    portParam?: number
    secureParam?: boolean
    fromParam?: string
    userSecret?: string
    passSecret?: string
    env?: Record<string, string | undefined>
}

export interface SmtpSettings {
    host: string
    port: number
    secure: boolean
    from: string
    user: string
    pass: string
}

export const DEFAULT_SMTP_HOST = 'mentawise.com'
export const DEFAULT_SMTP_PORT = 465
export const DEFAULT_SMTP_SECURE = true
export const DEFAULT_SMTP_FROM = 'mail@caddrive.com'

export function resolveSmtpSettings(input: SmtpEnvInput = {}): SmtpSettings {
    const env = input.env ?? process.env
    const host = (input.hostParam || env['SMTP_HOST'] || DEFAULT_SMTP_HOST).trim()
    const port = input.portParam || Number(env['SMTP_PORT'] || DEFAULT_SMTP_PORT)
    const secure = env['SMTP_SECURE'] !== undefined
        ? env['SMTP_SECURE'] === 'true'
        : (input.secureParam !== undefined ? input.secureParam : port === DEFAULT_SMTP_PORT)
    const from = (input.fromParam || env['SMTP_FROM'] || DEFAULT_SMTP_FROM).trim()
    const inEmulatorWithoutSecret = env['FUNCTIONS_EMULATOR'] === 'true' && env['SMTP_USER'] === undefined
    const rawUser = inEmulatorWithoutSecret ? '' : (input.userSecret || env['SMTP_USER'] || '').trim()
    const user = rawUser && rawUser !== '__UNSET__' ? rawUser : ''
    const rawPass = (inEmulatorWithoutSecret ? '' : (input.passSecret || env['SMTP_PASS'] || '')).replace(/[\r\n]+$/, '')
    const pass = rawPass && rawPass !== '__UNSET__' ? rawPass : ''
    return { host, port, secure, from, user, pass }
}
