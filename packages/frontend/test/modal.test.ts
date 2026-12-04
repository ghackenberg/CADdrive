import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'

import { Modal } from '../src/scripts/components/modal/Modal'

test('Modal renders dialog, sheet, and drawer-left variants with accessible attributes and busy guard', () => {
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
        React.createElement(Modal, {
            open: true,
            onClose: () => {},
            portal: false,
            variant: 'dialog',
            size: 'lg',
            busy: true,
            title: 'Edit version',
            subtitle: 'v0.2.0',
            footer: React.createElement('button', { type: 'button' }, 'Save')
        }, React.createElement('div', null, 'Form fields'))
    )
    assert.ok(dialogHtml.includes('role="dialog"'))
    assert.ok(dialogHtml.includes('aria-modal="true"'))
    assert.ok(dialogHtml.includes('aria-labelledby="app-modal-title-'))
    assert.ok(dialogHtml.includes('app-modal app-modal--dialog app-modal--lg'))
    assert.ok(dialogHtml.includes('Edit version'))
    assert.ok(dialogHtml.includes('v0.2.0'))
    assert.ok(dialogHtml.includes('disabled=""'))
    assert.ok(dialogHtml.includes('class="app-modal-footer"'))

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
