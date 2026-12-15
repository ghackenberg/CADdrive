import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'

import nodemailer from 'nodemailer'
import nodemailerMjmlPkg from 'nodemailer-mjml'

const nodemailerMjml = typeof nodemailerMjmlPkg === 'function' ? nodemailerMjmlPkg : nodemailerMjmlPkg.default

import { renderCommentForEmail, renderPlainTextToHtml } from '../src/comment-email.ts'

const TEMPLATES_DIR = resolve(import.meta.dirname, '..', 'templates')

describe('comment-email renderer', () => {
    it('escapes raw HTML in plain text and comment body', () => {
        const plainHtml = renderPlainTextToHtml('<script>alert(1)</script>\nLine 2')
        assert.equal(plainHtml, '&lt;script&gt;alert(1)&lt;/script&gt;<br />Line 2')

        const rendered = renderCommentForEmail('<img src=x onerror=alert(1)>', 'https://caddrive.com')
        assert.ok(!rendered.commentHtml.includes('<img'))
        assert.ok(rendered.commentHtml.includes('&lt;img src=x onerror=alert(1)&gt;'))
    })

    it('extracts leading reply citations, inline part badges with variants, and attachment images', () => {
        const md = [
            '> [Replying to Georg Hackenberg](#comment-ref/c1?author=Georg): "Check clearance"',
            '',
            'Verified on [Front Camera Bracket](/products/p1/versions/v2/objects/0.1?v=1.4.0&cfg=longrange&cv=Long%20Range).',
            '',
            '![Viewport](/attachments/p1/a1/snap.png)'
        ].join('\n')

        const rendered = renderCommentForEmail(md, 'https://caddrive.com/')
        assert.ok(rendered.replyCitationHtml.includes('Replying to Georg Hackenberg'))
        assert.ok(!rendered.replyCitationHtml.includes('#comment-ref/'))
        assert.equal(rendered.referencedParts.length, 1)
        assert.equal(rendered.referencedParts[0].versionId, 'v2')
        assert.equal(rendered.referencedParts[0].variantKey, 'longrange')
        assert.equal(rendered.referencedParts[0].variantLabel, 'Long Range')
        assert.ok(rendered.commentHtml.includes('Front Camera Bracket'))
        assert.ok(rendered.commentHtml.includes('1.4.0 &middot; Long Range'))
        assert.ok(rendered.referencedPartsHtml.includes('Front Camera Bracket'))
        assert.deepEqual(rendered.imageAttachments, [{ attachmentId: 'a1', name: 'snap.png' }])
        assert.ok(!rendered.plainText.includes('#comment-ref/'))
    })
})

describe('MJML email templates', () => {
    it('includes header and footer partials in all 5 templates', () => {
        assert.equal(existsSync(resolve(TEMPLATES_DIR, 'partials', 'header.mjml')), true)
        assert.equal(existsSync(resolve(TEMPLATES_DIR, 'partials', 'footer.mjml')), true)
        for (const name of ['code.mjml', 'member.mjml', 'version.mjml', 'issue.mjml', 'comment.mjml']) {
            const raw = readFileSync(resolve(TEMPLATES_DIR, name), 'utf8')
            assert.ok(raw.includes('<mj-preview>{{preheader}}</mj-preview>'), `${name}: missing preheader`)
            assert.ok(raw.includes('<mj-include path="./partials/header.mjml" />'), `${name}: missing header include`)
            assert.ok(raw.includes('<mj-include path="./partials/footer.mjml" />'), `${name}: missing footer include`)
        }
    })

    it('compiles all 5 MJML templates via nodemailer-mjml without validation errors', async () => {
        const transporter = nodemailer.createTransport({ jsonTransport: true })
        transporter.use('compile', nodemailerMjml({ templateFolder: TEMPLATES_DIR }))

        const cases = [
            {
                name: 'code',
                data: { code: '482915', preheader: 'Use code 482915 to sign in.' }
            },
            {
                name: 'member',
                data: {
                    product: { name: 'FPV Drone 150%' },
                    inviterName: 'Georg Hackenberg',
                    roleLabel: 'Engineer',
                    roleSummary: 'Edit models, branches & issues',
                    date: '15 Dec 2026',
                    link: 'https://caddrive.com/products/p1/members',
                    image: 'https://caddrive.com/preview.png',
                    imageCaption: 'Latest 3D model preview',
                    imageAlt: '3D preview',
                    preheader: 'Invited to FPV Drone 150%'
                }
            },
            {
                name: 'version',
                data: {
                    product: { name: 'FPV Drone 150%' },
                    user: { name: 'Georg Hackenberg' },
                    version: { major: 1, minor: 4, patch: 0, modelType: 'mpd' },
                    hasDescription: true,
                    descriptionHtml: 'Reinforced motor arm mounts.',
                    date: '15 Dec 2026',
                    link: 'https://caddrive.com/products/p1/versions/v1',
                    image: 'https://caddrive.com/preview.png',
                    imageCaption: 'Version 1.4.0 snapshot',
                    imageAlt: '3D preview',
                    preheader: 'Version 1.4.0 published'
                }
            },
            {
                name: 'issue',
                data: {
                    product: { name: 'FPV Drone 150%' },
                    user: { name: 'Georg Hackenberg' },
                    issue: { number: 42, label: 'Check propeller guard clearance' },
                    milestoneLabel: 'v1.5 Flight Test',
                    date: '15 Dec 2026',
                    link: 'https://caddrive.com/products/p1/issues/i1',
                    image: 'https://caddrive.com/preview.png',
                    imageCaption: 'Latest 3D model preview',
                    imageAlt: '3D preview',
                    preheader: 'Issue #42 opened'
                }
            },
            {
                name: 'comment',
                data: {
                    product: { name: 'FPV Drone 150%' },
                    user: { name: 'Georg Hackenberg' },
                    issue: { number: 42, label: 'Check propeller guard clearance' },
                    hasAction: true,
                    actionBadge: 'Closed',
                    actionStateLabel: 'closed',
                    replyCitation: '<b>Replying to Georg:</b> Check clearance',
                    commentHtml: '<div>Verified on <a href="https://caddrive.com">Bracket</a>.</div>',
                    referencedPartsHtml: '<a href="https://caddrive.com">Bracket</a>',
                    images: [{ url: 'https://caddrive.com/preview.png', caption: '3D highlight preview', alt: 'Preview', link: 'https://caddrive.com/products/p1/issues/i1' }],
                    date: '15 Dec 2026',
                    link: 'https://caddrive.com/products/p1/issues/i1',
                    preheader: 'New comment on Issue #42'
                }
            }
        ]

        for (const c of cases) {
            const info = await transporter.sendMail({
                from: 'mail@caddrive.com',
                to: 'test@example.com',
                subject: `Test ${c.name}`,
                templateName: c.name,
                templateData: c.data
            })
            const parsed = JSON.parse(info.message)
            assert.ok(typeof parsed.html === 'string' && parsed.html.includes('<!doctype html>'), `${c.name}: expected compiled HTML`)
        }
    })
})
