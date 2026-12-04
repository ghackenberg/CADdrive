import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'

import { EditorSaveModal } from '../src/scripts/components/editor/EditorSaveModal'
import { BaseModal } from '../src/scripts/components/modal/BaseModal'
import { ConfirmDialog } from '../src/scripts/components/modal/ConfirmDialog'
import { Modal } from '../src/scripts/components/modal/Modal'
import { NoticeDialog } from '../src/scripts/components/modal/NoticeDialog'

test('Modal & BaseModal render dialog, form, adornment, describedby, sheet, and drawer-left variants', () => {
    assert.equal(BaseModal, Modal)

    const closedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Modal, {
            open: false,
            onClose: () => {},
            portal: false,
            title: 'Hidden'
        }, React.createElement('p', null, 'Hidden body'))
    )
    assert.equal(closedHtml, '')

    const dialogHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(BaseModal, {
            open: true,
            onClose: () => {},
            portal: false,
            variant: 'dialog',
            size: 'lg',
            as: 'form',
            busy: true,
            title: 'Edit version',
            titleAdornment: React.createElement('span', { className: 'badge' }, 'v0.2.0'),
            subtitle: 'Update metadata',
            footer: React.createElement('button', { type: 'submit' }, 'Save')
        }, React.createElement('div', null, 'Form fields'))
    )
    assert.ok(dialogHtml.startsWith('<div class="app-modal-backdrop app-modal-backdrop--dialog"><form role="dialog"'))
    assert.ok(dialogHtml.includes('aria-modal="true"'))
    assert.ok(dialogHtml.includes('aria-labelledby="app-modal-title-'))
    assert.ok(dialogHtml.includes('aria-describedby="app-modal-subtitle-'))
    assert.ok(dialogHtml.includes('app-modal app-modal--dialog app-modal--lg app-modal--form'))
    assert.ok(dialogHtml.includes('Edit version'))
    assert.ok(dialogHtml.includes('v0.2.0'))
    assert.ok(dialogHtml.includes('Update metadata'))
    assert.ok(dialogHtml.includes('disabled=""'))
    assert.ok(dialogHtml.includes('class="app-modal-footer"'))

    const explicitFormHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Modal, {
            open: true,
            onClose: () => {},
            portal: false,
            surface: 'form',
            tone: 'primary',
            title: 'Explicit form surface'
        }, React.createElement('div', null, 'Body'))
    )
    assert.ok(explicitFormHtml.includes('app-modal app-modal--dialog app-modal--md app-modal--form app-modal--tone-primary'))

    const sheetHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Modal, {
            open: true,
            onClose: () => {},
            portal: false,
            variant: 'sheet',
            title: 'Account'
        }, React.createElement('div', null, 'Menu'))
    )
    assert.ok(sheetHtml.includes('app-modal-backdrop--sheet'))
    assert.ok(sheetHtml.includes('app-modal--sheet'))
    assert.equal(sheetHtml.includes('aria-describedby='), false)

    const drawerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Modal, {
            open: true,
            onClose: () => {},
            portal: false,
            variant: 'drawer-left',
            title: 'CADdrive'
        }, React.createElement('nav', null, 'Links'))
    )
    assert.ok(drawerHtml.includes('app-modal-backdrop--drawer-left'))
    assert.ok(drawerHtml.includes('app-modal--drawer-left'))
})

test('ConfirmDialog renders compact danger dialog with accessible buttons and error banner', () => {
    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ConfirmDialog, {
            open: true,
            onClose: () => {},
            onConfirm: () => {},
            portal: false,
            title: 'Delete issue?',
            subtitle: '#12 Stiff frame',
            message: 'This action cannot be undone.',
            confirmLabel: 'Delete',
            cancelLabel: 'Keep',
            tone: 'danger',
            errorMessage: 'Network error'
        })
    )
    assert.ok(html.includes('app-modal--sm app-confirm-dialog app-modal--confirm app-modal--tone-danger'))
    assert.ok(html.includes('app-confirm-header-icon app-confirm-header-icon--danger'))
    assert.ok(html.includes('Delete issue?'))
    assert.ok(html.includes('#12 Stiff frame'))
    assert.ok(html.includes('This action cannot be undone.'))
    assert.ok(html.includes('button fill red editor-icon-btn'))
    assert.ok(html.includes('>Delete<'))
    assert.ok(html.includes('>Keep<'))
    assert.ok(html.includes('role="alert"'))
    assert.ok(html.includes('Network error'))

    const primaryConfirmHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ConfirmDialog, {
            open: true,
            onClose: () => {},
            onConfirm: () => {},
            portal: false,
            title: 'Apply snapshot?',
            tone: 'primary',
            confirmLabel: 'Apply'
        })
    )
    assert.ok(primaryConfirmHtml.includes('app-modal--sm app-confirm-dialog app-modal--confirm app-modal--tone-primary'))
    assert.ok(primaryConfirmHtml.includes('app-confirm-header-icon app-confirm-header-icon--primary'))
    assert.ok(primaryConfirmHtml.includes('button fill green editor-icon-btn'))
})

test('NoticeDialog renders info, warning, and error single-button notice dialogs', () => {
    const infoHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(NoticeDialog, {
            open: true,
            onClose: () => {},
            portal: false,
            title: 'Platform not supported yet',
            subtitle: 'Desktop installer',
            message: 'We do not support your platform yet!',
            buttonLabel: 'Continue',
            tone: 'info'
        })
    )
    assert.ok(infoHtml.includes('app-modal--sm app-notice-dialog app-modal--notice app-modal--tone-info'))
    assert.ok(infoHtml.includes('app-notice-header-icon app-notice-header-icon--info'))
    assert.ok(infoHtml.includes('app-notice-message'))
    assert.ok(infoHtml.includes('We do not support your platform yet!'))
    assert.ok(infoHtml.includes('button fill blue editor-icon-btn'))
    assert.ok(infoHtml.includes('>Continue<'))

    const warningHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(NoticeDialog, {
            open: true,
            onClose: () => {},
            portal: false,
            title: 'Unsaved preview',
            message: 'Check preview before uploading.',
            tone: 'warning'
        })
    )
    assert.ok(warningHtml.includes('app-notice-dialog app-modal--notice app-modal--tone-warning'))
    assert.ok(warningHtml.includes('app-notice-header-icon app-notice-header-icon--warning'))
    assert.ok(warningHtml.includes('button fill black editor-icon-btn'))
    assert.ok(warningHtml.includes('>OK<'))

    const errorHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(NoticeDialog, {
            open: true,
            onClose: () => {},
            portal: false,
            title: 'Upload failed',
            message: 'Could not upload attachment!',
            tone: 'error'
        })
    )
    assert.ok(errorHtml.includes('app-notice-dialog app-modal--notice app-modal--tone-error'))
    assert.ok(errorHtml.includes('app-notice-header-icon app-notice-header-icon--error'))
    assert.ok(errorHtml.includes('button fill red editor-icon-btn'))
})

test('EditorSaveModal renders inside shared Modal shell on server fallback', () => {
    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(EditorSaveModal, {
            isOpen: true,
            description: 'Wing bracket',
            bump: 'minor',
            nextSemVer: { major: 1, minor: 2, patch: 0 },
            baseVersionLabel: '1.1.0',
            pendingOperationsCount: 3,
            isSaving: false,
            onDescriptionChange: () => {},
            onBumpChange: () => {},
            onConfirmSave: () => {},
            onCancel: () => {}
        })
    )
    assert.ok(html.includes('app-modal-backdrop app-modal-backdrop--dialog editor-save-backdrop'))
    assert.ok(html.includes('app-modal app-modal--dialog app-modal--md editor-save-form app-modal--form'))
    assert.ok(html.includes('Save Snapshot'))
    assert.ok(html.includes('v1.2.0'))
    assert.ok(html.includes('Based on v1.1.0'))
    assert.ok(html.includes('3 new changes'))
    assert.ok(html.includes('id="editor-version-description"'))
    assert.ok(html.includes('type="text"'))
    assert.ok(html.includes('button stroke gray editor-icon-btn'))
    assert.ok(html.includes('type="submit" class="button fill green editor-icon-btn"'))

    const prefixedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(EditorSaveModal, {
            isOpen: true,
            description: 'Tail fin',
            bump: 'patch',
            nextSemVer: { major: 1, minor: 1, patch: 1 },
            baseVersionLabel: 'v1.1.0',
            pendingOperationsCount: 1,
            isSaving: false,
            onDescriptionChange: () => {},
            onBumpChange: () => {},
            onConfirmSave: () => {},
            onCancel: () => {}
        })
    )
    assert.ok(prefixedHtml.includes('Based on v1.1.0'))
    assert.equal(prefixedHtml.includes('vv1.1.0'), false)
    assert.ok(prefixedHtml.includes('1 new change<'))
})
