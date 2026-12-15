import { createHash, randomInt } from 'crypto'
import { existsSync } from 'fs'
import { join } from 'path'

import { App, getApps, initializeApp } from 'firebase-admin/app'
import { Auth, getAuth } from 'firebase-admin/auth'
import { FieldValue, Firestore, getFirestore } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import { defineBoolean, defineInt, defineSecret, defineString } from 'firebase-functions/params'
import { setGlobalOptions } from 'firebase-functions/v2'
import { onDocumentWritten } from 'firebase-functions/v2/firestore'
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https'
import nodemailer, { Transporter } from 'nodemailer'
import nodemailerMjml from 'nodemailer-mjml'
import shortid from 'shortid'

import {
    CustomLDrawModel,
    parseUvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import {
    AccountDeletionStore,
    AccountProductInfo,
    ActiveProductMember,
    SoleManagerError,
    executeAccountDeletion
} from './account-deletion'
import { renderCommentForEmail, renderPlainTextToHtml } from './comment-email'
import {
    OtpAuthProvider,
    OtpAuthStore,
    resolveVerifiedOtpUser
} from './otp-auth'
import {
    DEFAULT_SMTP_FROM,
    DEFAULT_SMTP_HOST,
    DEFAULT_SMTP_PORT,
    DEFAULT_SMTP_SECURE,
    resolveSmtpSettings
} from './smtp-config'

setGlobalOptions({ region: 'europe-west3' })

const SCHEMA_VERSION = 1
const OTP_TTL_MS = 10 * 60 * 1000
const OTP_MAX_ATTEMPTS = 3

function getAdminApp(): App {
    const apps = getApps()
    return apps[0] || initializeApp()
}

function getDb(): Firestore {
    return getFirestore(getAdminApp())
}

function getAdminAuth(): Auth {
    return getAuth(getAdminApp())
}

function hashOtpCode(tokenId: string, code: string): string {
    return createHash('sha256').update(`${tokenId}:${code}`).digest('hex')
}

function isDevOrEmulator(): boolean {
    const projectId = process.env['GCLOUD_PROJECT'] || process.env['GCP_PROJECT'] || ''
    return (
        process.env['FUNCTIONS_EMULATOR'] === 'true' ||
        process.env['ALLOW_DEMO_OTP'] === 'true' ||
        projectId === 'caddrive-dev' ||
        projectId.startsWith('demo-')
    )
}

const smtpUserSecret = defineSecret('SMTP_USER')
const smtpPassSecret = defineSecret('SMTP_PASS')
const smtpHostParam = defineString('SMTP_HOST', {
    default: DEFAULT_SMTP_HOST,
    label: 'SMTP Host',
    description: 'Mail server hostname (mentawise.com)'
})
const smtpPortParam = defineInt('SMTP_PORT', {
    default: DEFAULT_SMTP_PORT,
    label: 'SMTP Port',
    description: 'SMTP port (465 TLS/SSL)'
})
const smtpSecureParam = defineBoolean('SMTP_SECURE', {
    default: DEFAULT_SMTP_SECURE,
    label: 'SMTP Implicit TLS',
    description: 'true for port 465 TLS/SSL, false for port 587 STARTTLS'
})
const smtpFromParam = defineString('SMTP_FROM', {
    default: DEFAULT_SMTP_FROM,
    label: 'SMTP From Address',
    description: 'Sender email address for OTP and notification mails'
})
const appBaseUrlParam = defineString('APP_BASE_URL', {
    default: '',
    label: 'App Base URL',
    description: 'Canonical Hosting URL for links inside notification emails'
})

function getAppBaseUrl(): string {
    const paramUrl = appBaseUrlParam.value() || process.env['APP_BASE_URL'] || ''
    if (paramUrl) {
        return paramUrl.replace(/\/+$/, '')
    }
    const projectId = process.env['GCLOUD_PROJECT'] || process.env['GCP_PROJECT'] || 'caddrive-dev'
    return `https://${projectId}.web.app`
}

let transporterPromise: Promise<Transporter> | null = null

function getSmtpSettings() {
    const inEmulatorWithoutSecret = process.env['FUNCTIONS_EMULATOR'] === 'true' && process.env['SMTP_USER'] === undefined
    return resolveSmtpSettings({
        hostParam: smtpHostParam.value(),
        portParam: smtpPortParam.value(),
        secureParam: smtpSecureParam.value(),
        fromParam: smtpFromParam.value(),
        userSecret: inEmulatorWithoutSecret ? '' : smtpUserSecret.value(),
        passSecret: inEmulatorWithoutSecret ? '' : smtpPassSecret.value()
    })
}

async function getTransporter(): Promise<Transporter> {
    if (!transporterPromise) {
        transporterPromise = (async () => {
            const { host, port, secure, user, pass } = getSmtpSettings()
            let transporter: Transporter
            if (host && user && pass) {
                transporter = nodemailer.createTransport({
                    host,
                    port,
                    secure,
                    auth: { user, pass }
                })
            } else {
                console.info('[MAIL] SMTP credentials pending; using jsonTransport fallback.')
                transporter = nodemailer.createTransport({ jsonTransport: true })
            }
            const templateFolder = existsSync(join(__dirname, '..', 'templates'))
                ? join(__dirname, '..', 'templates')
                : join(process.cwd(), 'templates')
            if (existsSync(templateFolder)) {
                transporter.use('compile', nodemailerMjml({ templateFolder }))
            }
            return transporter
        })()
    }
    return transporterPromise
}

async function sendTemplateMail(
    to: string,
    subject: string,
    templateName: string,
    templateData: Record<string, unknown>,
    fallbackText: string
): Promise<void> {
    const transporter = await getTransporter()
    const { from } = getSmtpSettings()
    const templateDir = existsSync(join(__dirname, '..', 'templates'))
        ? join(__dirname, '..', 'templates')
        : join(process.cwd(), 'templates')
    const hasTemplate = existsSync(join(templateDir, `${templateName}.mjml`))
    const logoPath = join(templateDir, 'assets', 'caddrive-logo.png')
    const attachments = existsSync(logoPath)
        ? [{ filename: 'caddrive-logo.png', path: logoPath, cid: 'caddrive-logo' }]
        : []
    if (hasTemplate) {
        try {
            await transporter.sendMail({
                from,
                to,
                subject,
                templateName,
                templateData,
                attachments
            } as nodemailer.SendMailOptions)
            return
        } catch (error) {
            console.error(`Template compilation/send failed (${templateName} -> ${to}), falling back to plaintext:`, error)
        }
    }
    try {
        await transporter.sendMail({
            from,
            to,
            subject,
            text: fallbackText
        })
    } catch (error) {
        console.warn(`Email dispatch skipped (${templateName} -> ${to}):`, error)
    }
}

async function getNotifiableMemberEmails(db: Firestore, productId: string, actorUserId: string): Promise<string[]> {
    const membersSnap = await db.collection('products').doc(productId).collection('members')
        .where('deleted', '==', null)
        .get()
    const emails: string[] = []
    for (const memberDoc of membersSnap.docs) {
        const uid = String(memberDoc.data()['userId'] || '')
        if (!uid || uid === actorUserId) {
            continue
        }
        const userSnap = await db.collection('users').doc(uid).get()
        if (!userSnap.exists) {
            continue
        }
        const userData = userSnap.data() || {}
        if (userData['deleted'] == null && userData['emailNotification'] && typeof userData['email'] === 'string') {
            emails.push(userData['email'])
        }
    }
    return emails
}

const ROLE_INFO: Record<string, { label: string; summary: string }> = {
    manager: { label: 'Manager', summary: 'Manage members, milestones, models & settings' },
    engineer: { label: 'Engineer', summary: 'Edit models, branches & issues' },
    customer: { label: 'Customer', summary: 'View models, inspect versions & comment on issues' }
}

function formatEmailDate(ts?: number): string {
    return new Date(ts || Date.now()).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    })
}

async function getStorageReadUrl(storagePath: string): Promise<string | undefined> {
    try {
        const file = getStorage(getAdminApp()).bucket().file(storagePath)
        const [exists] = await file.exists()
        if (!exists) {
            return undefined
        }
        const [signedUrl] = await file.getSignedUrl({
            action: 'read',
            expires: Date.now() + 30 * 24 * 60 * 60 * 1000
        })
        return signedUrl
    } catch {
        return undefined
    }
}

async function getLatestProductPreview(
    db: Firestore,
    productId: string,
    productName: string
): Promise<{ url: string; caption: string; alt: string } | undefined> {
    try {
        const snap = await db.collection('products').doc(productId).collection('versions')
            .where('deleted', '==', null)
            .orderBy('created', 'desc')
            .limit(1)
            .get()
        const docSnap = snap.docs[0]
        if (!docSnap) {
            return undefined
        }
        const data = docSnap.data() || {}
        if (data['imageType'] !== 'png') {
            return undefined
        }
        const url = await getStorageReadUrl(`uploads/products/${productId}/versions/${docSnap.id}.png`)
        if (!url) {
            return undefined
        }
        const ver = `${String(data['major'] ?? 0)}.${String(data['minor'] ?? 0)}.${String(data['patch'] ?? 0)}`
        return {
            url,
            caption: `Latest 3D model preview · ${productName} (v${ver})`,
            alt: `${productName} v${ver} 3D model preview`
        }
    } catch {
        return undefined
    }
}

function computeUvrSummary(text: string, modelType: string): Record<string, unknown> | null {
    if (modelType !== 'ldr' && modelType !== 'mpd' && modelType !== 'ldraw-model') {
        return null
    }
    const emptySummary = {
        isUvr: false,
        is150Percent: false,
        variantCount: 0,
        invalidVariantCount: 0,
        featureCount: 0,
        partModuleCount: 0,
        variantNames: [] as string[]
    }
    try {
        if (modelType !== 'ldraw-model' && !/\b(?:ct|ft|pt)_/i.test(text)) {
            return emptySummary
        }
        if (modelType === 'ldraw-model' && !text.includes('ct_') && !text.includes('ft_') && !text.includes('pt_')) {
            return emptySummary
        }
        const uvr = modelType === 'ldraw-model'
            ? parseUvrModel(JSON.parse(text) as CustomLDrawModel)
            : parseUvrModel(text)
        if (!uvr.isUvrModel) {
            return emptySummary
        }
        let invalidVariantCount = 0
        for (const cfg of uvr.configurations) {
            if (!validateUvrSelection(uvr, cfg.id).valid) {
                invalidVariantCount++
            }
        }
        return {
            isUvr: true,
            is150Percent: uvr.is150Percent,
            variantCount: uvr.configurations.length,
            invalidVariantCount,
            featureCount: Object.keys(uvr.features).length,
            partModuleCount: Object.keys(uvr.parts).length,
            variantNames: uvr.configurations.map(cfg => cfg.name)
        }
    } catch {
        return null
    }
}

export const requestEmailOtp = onRequest({
    cors: true,
    secrets: [smtpUserSecret, smtpPassSecret]
}, async (req, res) => {
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' })
        return
    }
    const body = (req.body || {}) as { email?: unknown }
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Valid email is required' })
        return
    }

    const tokenId = shortid()
    const demoCode = isDevOrEmulator() && email === 'demo@caddrive.com'
    const code = demoCode ? '000000' : String(randomInt(0, 1000000)).padStart(6, '0')
    const created = Date.now()

    await getDb().collection('authOtpTokens').doc(tokenId).set({
        tokenId,
        email,
        codeHash: hashOtpCode(tokenId, code),
        attempts: 0,
        created,
        expiresAt: created + OTP_TTL_MS,
        usedAt: null
    })

    if (process.env['FUNCTIONS_EMULATOR'] === 'true') {
        console.log(`[OTP][EMULATOR] ${email} tokenId=${tokenId} code=${code}`)
    }

    await sendTemplateMail(
        email,
        `[CADdrive] Your sign-in code: ${code}`,
        'code',
        {
            code,
            preheader: `Use code ${code} to sign in to CADdrive (valid for 10 minutes).`
        },
        `Your CADdrive verification code is: ${code}\n\nValid for 10 minutes (up to 3 attempts). If you did not request this code, you can ignore this email.`
    )

    res.status(200).json({ tokenId })
})

export const verifyEmailOtp = onRequest({ cors: true }, async (req, res) => {
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' })
        return
    }
    const body = (req.body || {}) as { tokenId?: unknown; code?: unknown }
    const tokenId = typeof body.tokenId === 'string' ? body.tokenId.trim() : ''
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    if (!tokenId || !code) {
        res.status(400).json({ error: 'tokenId and code are required' })
        return
    }

    const db = getDb()
    const tokenRef = db.collection('authOtpTokens').doc(tokenId)
    const verification = await db.runTransaction(async tx => {
        const snap = await tx.get(tokenRef)
        if (!snap.exists) {
            return { status: 404, error: 'Token not found', email: '' }
        }
        const data = snap.data() || {}
        const attempts = Number(data['attempts'] || 0) + 1
        if (data['usedAt'] != null || Date.now() > Number(data['expiresAt'] || 0) || attempts > OTP_MAX_ATTEMPTS) {
            tx.update(tokenRef, { attempts })
            return { status: 404, error: 'Token expired or exhausted', email: '' }
        }
        const expectedHash = String(data['codeHash'] || '')
        if (hashOtpCode(tokenId, code) !== expectedHash) {
            tx.update(tokenRef, { attempts })
            return { status: 400, error: 'Invalid verification code', email: '' }
        }
        tx.update(tokenRef, { attempts, usedAt: Date.now() })
        return { status: 200, error: '', email: String(data['email'] || '') }
    })

    if (verification.status !== 200) {
        res.status(verification.status).json({ error: verification.error })
        return
    }

    const email = verification.email.trim().toLowerCase()
    const auth = getAdminAuth()

    const store: OtpAuthStore = {
        async getUserById(uid) {
            const snap = await db.collection('users').doc(uid).get()
            return snap.exists ? (snap.data() as Record<string, unknown>) : null
        },
        async getPublicUserById(uid) {
            const snap = await db.collection('users_public').doc(uid).get()
            return snap.exists ? (snap.data() as Record<string, unknown>) : null
        },
        async findActiveUsersByEmail(targetEmail) {
            const snap = await db.collection('users')
                .where('email', '==', targetEmail)
                .where('deleted', '==', null)
                .get()
            return snap.docs.map(docSnap => ({
                id: docSnap.id,
                data: docSnap.data() as Record<string, unknown>
            }))
        },
        async writeUserBundle({ uid, userRecord, publicRecord, deleteOrphanIds }) {
            const batch = db.batch()
            batch.set(db.collection('users').doc(uid), userRecord, { merge: true })
            batch.set(db.collection('users_public').doc(uid), publicRecord, { merge: true })
            for (const orphanId of deleteOrphanIds) {
                if (orphanId && orphanId !== uid) {
                    batch.delete(db.collection('users').doc(orphanId))
                    batch.delete(db.collection('users_public').doc(orphanId))
                }
            }
            await batch.commit()
        }
    }

    const authProvider: OtpAuthProvider = {
        async getUserByEmail(targetEmail) {
            const record = await auth.getUserByEmail(targetEmail)
            return {
                uid: record.uid,
                email: record.email,
                displayName: record.displayName
            }
        },
        async createUser(input) {
            const record = await auth.createUser(input)
            return {
                uid: record.uid,
                email: record.email,
                displayName: record.displayName
            }
        },
        async setCustomUserClaims(uid, claims) {
            await auth.setCustomUserClaims(uid, claims)
        },
        async createCustomToken(uid, claims) {
            return auth.createCustomToken(uid, claims)
        }
    }

    const result = await resolveVerifiedOtpUser({
        email,
        store,
        auth: authProvider,
        generateId: shortid,
        schemaVersion: SCHEMA_VERSION
    })

    res.status(200).json({ customToken: result.customToken, user: result.user })
})

export const onUserWrite = onDocumentWritten('users/{userId}', async event => {
    const after = event.data?.after.data() as Record<string, unknown> | undefined
    const userId = event.params['userId']
    if (!after || !userId) {
        return
    }
    const db = getDb()
    const name = typeof after['name'] === 'string' ? after['name'] : null
    await db.collection('users_public').doc(userId).set({
        userId,
        name,
        nameLower: name ? name.toLowerCase() : null,
        pictureId: typeof after['pictureId'] === 'string' ? after['pictureId'] : null,
        created: Number(after['created'] || 0),
        updated: Number(after['updated'] || 0),
        deleted: (after['deleted'] as number) ?? null,
        schemaVersion: Number(after['schemaVersion'] || SCHEMA_VERSION)
    }, { merge: true })

    const before = event.data?.before.data() as Record<string, unknown> | undefined
    if (Boolean(before?.['admin']) !== Boolean(after['admin'])) {
        await getAdminAuth().setCustomUserClaims(userId, { admin: Boolean(after['admin']) }).catch(() => undefined)
    }
})

export const onMemberWrite = onDocumentWritten({
    document: 'products/{productId}/members/{memberId}',
    secrets: [smtpUserSecret, smtpPassSecret]
}, async event => {
    const productId = event.params['productId']
    if (!productId) {
        return
    }
    const db = getDb()
    const productRef = db.collection('products').doc(productId)
    const [productSnap, membersSnap] = await Promise.all([
        productRef.get(),
        productRef.collection('members').where('deleted', '==', null).get()
    ])
    if (!productSnap.exists) {
        return
    }

    const memberIds: string[] = []
    const memberRoles: { [uid: string]: string } = {}
    for (const mDoc of membersSnap.docs) {
        const data = mDoc.data()
        const uid = String(data['userId'] || '')
        const role = String(data['role'] || 'customer')
        if (uid) {
            if (!memberIds.includes(uid)) {
                memberIds.push(uid)
            }
            memberRoles[uid] = role
        }
    }

    await productRef.update({
        memberIds,
        memberRoles,
        'stats.memberCount': membersSnap.size,
        updated: Date.now()
    })

    const before = event.data?.before.data() as Record<string, unknown> | undefined
    const after = event.data?.after.data() as Record<string, unknown> | undefined
    if (!before && after && after['deleted'] == null) {
        const uid = String(after['userId'] || '')
        const inviterUid = typeof after['invitedByUserId'] === 'string' ? after['invitedByUserId'] : ''
        const [userSnap, inviterSnap] = await Promise.all([
            uid ? db.collection('users').doc(uid).get() : Promise.resolve(null),
            inviterUid && inviterUid !== uid ? db.collection('users').doc(inviterUid).get() : Promise.resolve(null)
        ])
        const userData = userSnap?.data()
        if (userData && userData['emailNotification'] && typeof userData['email'] === 'string') {
            const productData = productSnap.data() || {}
            const productName = String(productData['name'] || productId)
            const roleKey = String(after['role'] || 'customer')
            const roleMeta = ROLE_INFO[roleKey] || { label: roleKey, summary: 'Collaborate on CADdrive' }
            const inviterName = typeof inviterSnap?.data()?.['name'] === 'string' && inviterSnap.data()!['name']
                ? String(inviterSnap.data()!['name'])
                : ''
            const preview = await getLatestProductPreview(db, productId, productName)
            const link = `${getAppBaseUrl()}/products/${productId}/members`
            await sendTemplateMail(
                userData['email'],
                `[CADdrive] ${productName}: Invited as ${roleMeta.label}${inviterName ? ` by ${inviterName}` : ''}`,
                'member',
                {
                    product: { ...productData, name: productName },
                    user: userData,
                    member: after,
                    inviterName,
                    roleLabel: roleMeta.label,
                    roleSummary: roleMeta.summary,
                    date: formatEmailDate(Number(after['created'] || 0)),
                    link,
                    image: preview?.url,
                    imageCaption: preview?.caption,
                    imageAlt: preview?.alt,
                    preheader: `${inviterName ? `${inviterName} invited you` : 'You were invited'} as ${roleMeta.label} to ${productName} on CADdrive.`
                },
                `${inviterName ? `${inviterName} added you` : 'You were added'} to ${productName} as ${roleMeta.label} (${roleMeta.summary}).\n\nOpen in CADdrive: ${link}`
            )
        }
    }
})

export const onVersionWrite = onDocumentWritten({
    document: 'products/{productId}/versions/{versionId}',
    secrets: [smtpUserSecret, smtpPassSecret]
}, async event => {
    const productId = event.params['productId']
    const versionId = event.params['versionId']
    if (!productId || !versionId) {
        return
    }
    const db = getDb()
    const productRef = db.collection('products').doc(productId)
    const [productSnap, versionsSnap] = await Promise.all([
        productRef.get(),
        productRef.collection('versions').where('deleted', '==', null).get()
    ])
    if (!productSnap.exists) {
        return
    }

    await productRef.update({
        'stats.versionCount': versionsSnap.size,
        updated: Date.now()
    })

    const before = event.data?.before.data() as Record<string, unknown> | undefined
    const after = event.data?.after.data() as Record<string, unknown> | undefined
    if (!after || after['deleted'] != null) {
        return
    }

    const modelType = String(after['modelType'] || '')
    if (!after['uvrSummary'] && (modelType === 'ldr' || modelType === 'mpd' || modelType === 'ldraw-model')) {
        try {
            const bucket = getStorage(getAdminApp()).bucket()
            const [bytes] = await bucket.file(`uploads/products/${productId}/versions/${versionId}.${modelType}`).download()
            const summary = computeUvrSummary(bytes.toString('utf8'), modelType)
            if (summary) {
                await productRef.collection('versions').doc(versionId).update({ uvrSummary: summary })
            }
        } catch {
            // Storage object may not exist yet or cannot be parsed
        }
    }

    if (!before) {
        const actorUid = String(after['userId'] || '')
        const productData = productSnap.data() || {}
        const productName = String(productData['name'] || productId)
        const versionStr = `${String(after['major'])}.${String(after['minor'])}.${String(after['patch'])}`
        const [actorSnap, emails, imageUrl] = await Promise.all([
            actorUid ? db.collection('users').doc(actorUid).get() : Promise.resolve(null),
            getNotifiableMemberEmails(db, productId, actorUid),
            after['imageType'] === 'png'
                ? getStorageReadUrl(`uploads/products/${productId}/versions/${versionId}.png`)
                : Promise.resolve(undefined)
        ])
        const actorData = actorSnap?.data() || { name: 'Member' }
        const actorName = String(actorData['name'] || 'Member')
        const rawDescription = String(after['description'] || '').trim()
        const descriptionHtml = renderPlainTextToHtml(rawDescription)
        const link = `${getAppBaseUrl()}/products/${productId}/versions/${versionId}`
        for (const to of emails) {
            await sendTemplateMail(
                to,
                `[CADdrive] ${productName}: Version ${versionStr} published`,
                'version',
                {
                    product: { ...productData, name: productName },
                    user: { ...actorData, name: actorName },
                    version: after,
                    hasDescription: Boolean(descriptionHtml),
                    descriptionHtml,
                    date: formatEmailDate(Number(after['created'] || 0)),
                    link,
                    image: imageUrl,
                    imageCaption: `Version ${versionStr} snapshot · ${String(after['modelType'] || 'model')}`,
                    imageAlt: `${productName} version ${versionStr} 3D preview`,
                    preheader: `${actorName} published version ${versionStr} in ${productName}.`
                },
                `Version ${versionStr} published in ${productName} by ${actorName}.${rawDescription ? `\n\n${rawDescription}` : ''}\n\nInspect in CADdrive: ${link}`
            )
        }
    }
})

export const onMilestoneWrite = onDocumentWritten('products/{productId}/milestones/{milestoneId}', async event => {
    const productId = event.params['productId']
    if (!productId) {
        return
    }
    const db = getDb()
    const productRef = db.collection('products').doc(productId)
    const milestonesSnap = await productRef.collection('milestones').where('deleted', '==', null).get()
    const now = Date.now()
    let openCount = 0
    let closedCount = 0
    for (const mDoc of milestonesSnap.docs) {
        const end = Number(mDoc.data()['end'] || 0)
        if (end > 0 && end < now) {
            closedCount++
        } else {
            openCount++
        }
    }
    await productRef.update({
        'stats.openMilestoneCount': openCount,
        'stats.closedMilestoneCount': closedCount,
        updated: now
    }).catch(() => undefined)
})

async function syncMilestoneIssueCounts(db: Firestore, productId: string, milestoneId: string): Promise<void> {
    const [openSnap, closedSnap] = await Promise.all([
        db.collection('products').doc(productId).collection('issues')
            .where('milestoneId', '==', milestoneId)
            .where('state', '==', 'open')
            .where('deleted', '==', null)
            .get(),
        db.collection('products').doc(productId).collection('issues')
            .where('milestoneId', '==', milestoneId)
            .where('state', '==', 'closed')
            .where('deleted', '==', null)
            .get()
    ])
    await db.collection('products').doc(productId).collection('milestones').doc(milestoneId).update({
        openIssueCount: openSnap.size,
        closedIssueCount: closedSnap.size,
        updated: Date.now()
    }).catch(() => undefined)
}

export const onIssueWrite = onDocumentWritten({
    document: 'products/{productId}/issues/{issueId}',
    secrets: [smtpUserSecret, smtpPassSecret]
}, async event => {
    const productId = event.params['productId']
    const issueId = event.params['issueId']
    if (!productId || !issueId) {
        return
    }
    const db = getDb()
    const productRef = db.collection('products').doc(productId)
    const [productSnap, issuesSnap] = await Promise.all([
        productRef.get(),
        productRef.collection('issues').where('deleted', '==', null).get()
    ])
    if (!productSnap.exists) {
        return
    }

    let openCount = 0
    let closedCount = 0
    for (const iDoc of issuesSnap.docs) {
        if (iDoc.data()['state'] === 'closed') {
            closedCount++
        } else {
            openCount++
        }
    }
    await productRef.update({
        'stats.openIssueCount': openCount,
        'stats.closedIssueCount': closedCount,
        updated: Date.now()
    })

    const before = event.data?.before.data() as Record<string, unknown> | undefined
    const after = event.data?.after.data() as Record<string, unknown> | undefined
    const milestoneIds = new Set<string>()
    if (typeof before?.['milestoneId'] === 'string' && before['milestoneId']) {
        milestoneIds.add(before['milestoneId'])
    }
    if (typeof after?.['milestoneId'] === 'string' && after['milestoneId']) {
        milestoneIds.add(after['milestoneId'])
    }
    for (const mId of milestoneIds) {
        await syncMilestoneIssueCounts(db, productId, mId)
    }

    if (!before && after && after['deleted'] == null) {
        const actorUid = String(after['userId'] || '')
        const productData = productSnap.data() || {}
        const productName = String(productData['name'] || productId)
        const milestoneId = typeof after['milestoneId'] === 'string' ? after['milestoneId'] : ''
        const [actorSnap, emails, milestoneSnap, preview] = await Promise.all([
            actorUid ? db.collection('users').doc(actorUid).get() : Promise.resolve(null),
            getNotifiableMemberEmails(db, productId, actorUid),
            milestoneId ? db.collection('products').doc(productId).collection('milestones').doc(milestoneId).get() : Promise.resolve(null),
            getLatestProductPreview(db, productId, productName)
        ])
        const actorData = actorSnap?.data() || { name: 'Member' }
        const actorName = String(actorData['name'] || 'Member')
        const milestoneLabel = typeof milestoneSnap?.data()?.['label'] === 'string' ? String(milestoneSnap.data()!['label']) : ''
        const issueNumber = String(after['number'] || '')
        const issueLabel = String(after['label'] || '')
        const link = `${getAppBaseUrl()}/products/${productId}/issues/${issueId}`
        for (const to of emails) {
            await sendTemplateMail(
                to,
                `[CADdrive] ${productName}: Issue #${issueNumber} – ${issueLabel}`,
                'issue',
                {
                    product: { ...productData, name: productName },
                    user: { ...actorData, name: actorName },
                    issue: after,
                    milestoneLabel,
                    date: formatEmailDate(Number(after['created'] || 0)),
                    link,
                    image: preview?.url,
                    imageCaption: preview?.caption,
                    imageAlt: preview?.alt,
                    preheader: `${actorName} opened Issue #${issueNumber} in ${productName}.`
                },
                `Issue #${issueNumber}: ${issueLabel} opened in ${productName} by ${actorName}.${milestoneLabel ? ` Milestone: ${milestoneLabel}.` : ''}\n\nView issue: ${link}`
            )
        }
    }
})

export const onCommentWrite = onDocumentWritten({
    document: 'products/{productId}/issues/{issueId}/comments/{commentId}',
    secrets: [smtpUserSecret, smtpPassSecret]
}, async event => {
    const productId = event.params['productId']
    const issueId = event.params['issueId']
    if (!productId || !issueId) {
        return
    }
    const db = getDb()
    const issueRef = db.collection('products').doc(productId).collection('issues').doc(issueId)
    const commentsSnap = await issueRef.collection('comments').where('deleted', '==', null).get()
    await issueRef.update({
        commentCount: commentsSnap.size,
        updated: Date.now()
    }).catch(() => undefined)
    await db.collection('products').doc(productId).update({ updated: Date.now() }).catch(() => undefined)

    const before = event.data?.before.data() as Record<string, unknown> | undefined
    const after = event.data?.after.data() as Record<string, unknown> | undefined
    if (!before && after && after['deleted'] == null) {
        const action = String(after['action'] || 'none')
        if (action === 'close') {
            await issueRef.update({ state: 'closed', updated: Date.now() }).catch(() => undefined)
        } else if (action === 'reopen') {
            await issueRef.update({ state: 'open', updated: Date.now() }).catch(() => undefined)
        }
        const actorUid = String(after['userId'] || '')
        const appBaseUrl = getAppBaseUrl()
        const [productSnap, issueSnap, actorSnap, emails] = await Promise.all([
            db.collection('products').doc(productId).get(),
            issueRef.get(),
            actorUid ? db.collection('users').doc(actorUid).get() : Promise.resolve(null),
            getNotifiableMemberEmails(db, productId, actorUid)
        ])
        const productData = productSnap.data() || {}
        const productName = String(productData['name'] || productId)
        const issueData = issueSnap.data() || {}
        const issueNumber = String(issueData['number'] || '')
        const issueLabel = String(issueData['label'] || '')
        const actorData = actorSnap?.data() || { name: 'Member' }
        const actorName = String(actorData['name'] || 'Member')
        const rendered = renderCommentForEmail(String(after['text'] || ''), appBaseUrl)
        const link = `${appBaseUrl}/products/${productId}/issues/${issueId}`

        const images: Array<{ url: string; caption: string; alt: string; link: string }> = []
        const rawPreviews = Array.isArray(after['previews']) ? after['previews'] : []
        for (const previewItem of rawPreviews.slice(0, 4)) {
            if (previewItem && typeof previewItem === 'object' && typeof (previewItem as Record<string, unknown>)['storagePath'] === 'string') {
                const p = previewItem as Record<string, unknown>
                const url = await getStorageReadUrl(String(p['storagePath']))
                if (url) {
                    const partsCount = Array.isArray(p['objectPaths']) ? p['objectPaths'].length : 0
                    const captionParts = [
                        p['versionLabel'] ? String(p['versionLabel']) : '',
                        p['variantLabel'] ? String(p['variantLabel']) : '',
                        partsCount > 0 ? `${partsCount} highlighted ${partsCount === 1 ? 'part' : 'parts'}` : ''
                    ].filter(Boolean)
                    images.push({
                        url,
                        caption: `3D highlight preview${captionParts.length > 0 ? ` · ${captionParts.join(' · ')}` : ''}`,
                        alt: `${productName} highlighted 3D preview`,
                        link
                    })
                }
            }
        }
        if (images.length === 0) {
            for (const att of rendered.imageAttachments.slice(0, 2)) {
                const url = await getStorageReadUrl(`uploads/products/${productId}/attachments/${att.attachmentId}/${att.name}`)
                if (url) {
                    images.push({ url, caption: `Attachment · ${att.name}`, alt: att.name, link })
                }
            }
        }
        if (images.length === 0 && rendered.referencedParts.length > 0) {
            const seenVersions = new Set<string>()
            for (const part of rendered.referencedParts) {
                if (seenVersions.has(part.versionId) || images.length >= 2) continue
                seenVersions.add(part.versionId)
                const url = await getStorageReadUrl(`uploads/products/${productId}/versions/${part.versionId}.png`)
                if (url) {
                    images.push({
                        url,
                        caption: `3D preview · ${part.versionLabel || part.versionId} (referenced by part link)`,
                        alt: `${productName} ${part.versionLabel || ''} 3D preview`,
                        link
                    })
                }
            }
        }
        if (images.length === 0) {
            const fallbackPreview = await getLatestProductPreview(db, productId, productName)
            if (fallbackPreview) {
                images.push({ ...fallbackPreview, link })
            }
        }

        const hasAction = action === 'close' || action === 'reopen'
        const actionBadge = action === 'close' ? 'Closed' : action === 'reopen' ? 'Reopened' : ''
        const actionStateLabel = action === 'close' ? 'closed' : action === 'reopen' ? 'reopened' : ''

        for (const to of emails) {
            await sendTemplateMail(
                to,
                `[CADdrive] ${productName}: New comment on Issue #${issueNumber}`,
                'comment',
                {
                    product: { ...productData, name: productName },
                    issue: issueData,
                    user: { ...actorData, name: actorName },
                    comment: after,
                    hasAction,
                    actionBadge,
                    actionStateLabel,
                    replyCitation: rendered.replyCitationHtml,
                    commentHtml: rendered.commentHtml,
                    referencedPartsHtml: rendered.referencedPartsHtml,
                    images,
                    date: formatEmailDate(Number(after['created'] || 0)),
                    link,
                    preheader: `${actorName} commented on Issue #${issueNumber} in ${productName}.`
                },
                `New comment on Issue #${issueNumber} (${issueLabel}) in ${productName} by ${actorName}${hasAction ? ` [Issue ${actionStateLabel}]` : ''}:\n\n${rendered.plainText}\n\nReply in CADdrive: ${link}`
            )
        }
    }
})

export const onAttachmentWrite = onDocumentWritten('products/{productId}/attachments/{attachmentId}', async event => {
    const productId = event.params['productId']
    if (!productId) {
        return
    }
    await getDb().collection('products').doc(productId).update({ updated: Date.now() }).catch(() => undefined)
})

export const onSimulationWrite = onDocumentWritten('products/{productId}/simulations/{simulationId}', async event => {
    const productId = event.params['productId']
    if (!productId) {
        return
    }
    await getDb().collection('products').doc(productId).update({ updated: Date.now() }).catch(() => undefined)
})

export const onSimulationCommentWrite = onDocumentWritten('products/{productId}/simulations/{simulationId}/comments/{commentId}', async event => {
    const productId = event.params['productId']
    const simulationId = event.params['simulationId']
    if (!productId || !simulationId) {
        return
    }
    const db = getDb()
    const simulationRef = db.collection('products').doc(productId).collection('simulations').doc(simulationId)
    const commentsSnap = await simulationRef.collection('comments').where('deleted', '==', null).get()
    const now = Date.now()
    await simulationRef.update({
        commentCount: commentsSnap.size,
        updated: now
    }).catch(() => undefined)
    await db.collection('products').doc(productId).update({ updated: now }).catch(() => undefined)
})

const MAX_BATCH_WRITES = 450

async function commitBatchedOperations(
    db: Firestore,
    operations: Array<(batch: FirebaseFirestore.WriteBatch) => void>
): Promise<void> {
    for (let i = 0; i < operations.length; i += MAX_BATCH_WRITES) {
        const batch = db.batch()
        const chunk = operations.slice(i, i + MAX_BATCH_WRITES)
        for (const op of chunk) {
            op(batch)
        }
        await batch.commit()
    }
}

export const deleteAccount = onCall({ region: 'europe-west3' }, async request => {
    const uid = request.auth?.uid
    if (!uid) {
        throw new HttpsError('unauthenticated', 'Authentication is required to delete your account.')
    }

    const db = getDb()
    const bucket = getStorage(getAdminApp()).bucket()
    const auth = getAdminAuth()

    const store: AccountDeletionStore = {
        async getUserEmail(targetUid) {
            const userSnap = await db.collection('users').doc(targetUid).get()
            const email = userSnap.data()?.['email']
            return typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : null
        },
        async findActiveProductsForMember(targetUid) {
            const productsSnap = await db.collection('products')
                .where('memberIds', 'array-contains', targetUid)
                .where('deleted', '==', null)
                .get()
            const results: AccountProductInfo[] = []
            for (const productDoc of productsSnap.docs) {
                const productData = productDoc.data() || {}
                const membersSnap = await productDoc.ref.collection('members')
                    .where('deleted', '==', null)
                    .get()
                let activeMembers: ActiveProductMember[] = membersSnap.docs
                    .map(memberDoc => {
                        const mData = memberDoc.data() || {}
                        return {
                            memberId: memberDoc.id,
                            userId: String(mData['userId'] || ''),
                            role: String(mData['role'] || 'customer')
                        }
                    })
                    .filter(member => member.userId.length > 0)
                if (activeMembers.length === 0 && productData['memberRoles'] && typeof productData['memberRoles'] === 'object') {
                    activeMembers = Object.entries(productData['memberRoles'] as Record<string, unknown>)
                        .map(([memberUid, role]) => ({
                            memberId: memberUid,
                            userId: memberUid,
                            role: String(role || 'customer')
                        }))
                }
                results.push({
                    productId: productDoc.id,
                    name: String(productData['name'] || productDoc.id),
                    activeMembers
                })
            }
            return results
        },
        async leaveSharedProduct(productId, targetUid, now) {
            const productRef = db.collection('products').doc(productId)
            const [activeMembersSnap, assignedIssuesSnap] = await Promise.all([
                productRef.collection('members').where('deleted', '==', null).get(),
                productRef.collection('issues')
                    .where('deleted', '==', null)
                    .where('assignedUserIds', 'array-contains', targetUid)
                    .get()
            ])

            const operations: Array<(batch: FirebaseFirestore.WriteBatch) => void> = []
            const remainingMemberIds: string[] = []
            const remainingMemberRoles: { [memberUid: string]: string } = {}
            let remainingMemberCount = 0

            for (const memberDoc of activeMembersSnap.docs) {
                const mData = memberDoc.data() || {}
                const memberUid = String(mData['userId'] || '')
                if (memberUid === targetUid) {
                    operations.push(batch => {
                        batch.update(memberDoc.ref, {
                            deleted: now,
                            updated: now
                        })
                    })
                } else if (memberUid) {
                    remainingMemberCount++
                    if (!remainingMemberIds.includes(memberUid)) {
                        remainingMemberIds.push(memberUid)
                    }
                    remainingMemberRoles[memberUid] = String(mData['role'] || 'customer')
                }
            }

            operations.push(batch => {
                batch.update(productRef, {
                    memberIds: remainingMemberIds,
                    memberRoles: remainingMemberRoles,
                    'stats.memberCount': remainingMemberCount,
                    updated: now
                })
            })

            for (const issueDoc of assignedIssuesSnap.docs) {
                operations.push(batch => {
                    batch.update(issueDoc.ref, {
                        assignedUserIds: FieldValue.arrayRemove(targetUid),
                        updated: now
                    })
                })
            }

            await commitBatchedOperations(db, operations)
        },
        async hardDeleteSoloProduct(productId) {
            await db.recursiveDelete(db.collection('products').doc(productId))
            await bucket.deleteFiles({ prefix: `uploads/products/${productId}/` })
        },
        async deleteUserStorage(targetUid) {
            await bucket.deleteFiles({ prefix: `uploads/users/${targetUid}/` })
        },
        async deleteOtpTokensByEmail(email) {
            const tokensSnap = await db.collection('authOtpTokens')
                .where('email', '==', email)
                .get()
            const operations = tokensSnap.docs.map(tokenDoc => (batch: FirebaseFirestore.WriteBatch) => {
                batch.delete(tokenDoc.ref)
            })
            await commitBatchedOperations(db, operations)
        },
        async anonymizePublicUserAndDeleteUser(targetUid, now) {
            const publicRef = db.collection('users_public').doc(targetUid)
            const userRef = db.collection('users').doc(targetUid)
            const [publicSnap, userSnap] = await Promise.all([publicRef.get(), userRef.get()])
            const existingCreated = Number(publicSnap.data()?.['created'] ?? userSnap.data()?.['created'] ?? now)
            const existingSchemaVersion = Number(
                publicSnap.data()?.['schemaVersion'] ?? userSnap.data()?.['schemaVersion'] ?? SCHEMA_VERSION
            )
            const batch = db.batch()
            batch.set(publicRef, {
                userId: targetUid,
                name: null,
                nameLower: null,
                pictureId: null,
                created: existingCreated,
                updated: now,
                deleted: now,
                schemaVersion: existingSchemaVersion
            }, { merge: true })
            batch.delete(userRef)
            await batch.commit()
        }
    }

    try {
        return await executeAccountDeletion({
            uid,
            store,
            auth: {
                deleteUser: targetUid => auth.deleteUser(targetUid)
            }
        })
    } catch (err) {
        if (err instanceof SoleManagerError) {
            throw new HttpsError(
                'failed-precondition',
                'Cannot delete account while you are the sole manager of shared products.',
                {
                    code: 'SOLE_MANAGER_OF_SHARED_PRODUCTS',
                    products: err.blockingProducts
                }
            )
        }
        throw err
    }
})
