import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { UserRead } from 'productboard-common'

import { UserSettingsModalContent } from '../src/scripts/components/dialogs/UserSettingsModal'
import { AppHeaderContent } from '../src/scripts/components/layout/AppHeaderContent'
import {
    applyDocumentTheme,
    getInitialResolvedTheme,
    getThemeMetaColor,
    isThemePreference,
    normalizeThemePreference,
    persistThemePreference,
    readStoredThemePreference,
    resolveTheme,
    THEME_META_COLORS,
    THEME_STORAGE_KEY,
    ThemeProvider,
    useOptionalTheme,
    useTheme
} from '../src/scripts/contexts/Theme'
import { buildBreadcrumbs } from '../src/scripts/functions/breadcrumbs'

function makeUser(): UserRead {
    return {
        userId: 'user-1',
        created: 1000,
        updated: 1000,
        deleted: 0,
        email: 'alice@example.com',
        name: 'Alice Builder',
        pictureId: '',
        emailNotification: true,
        consent: true,
        admin: false
    }
}

function readFrontendSrc(...segments: string[]): string {
    const candidates = [
        path.resolve(__dirname, '..', '..', '..', 'src', ...segments),
        path.resolve(__dirname, '..', 'src', ...segments)
    ]
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return fs.readFileSync(candidate, 'utf8')
        }
    }
    throw new Error(`Could not locate src/${segments.join('/')} from ${__dirname}`)
}

test('theme preference helpers normalize, validate, store, and resolve light/dark/system cleanly', () => {
    assert.equal(isThemePreference('light'), true)
    assert.equal(isThemePreference('dark'), true)
    assert.equal(isThemePreference('system'), true)
    assert.equal(isThemePreference('sepia'), false)
    assert.equal(isThemePreference(null), false)

    assert.equal(normalizeThemePreference('dark'), 'dark')
    assert.equal(normalizeThemePreference('invalid'), 'system')
    assert.equal(normalizeThemePreference('invalid', 'light'), 'light')

    assert.equal(getThemeMetaColor('light'), THEME_META_COLORS.light)
    assert.equal(getThemeMetaColor('dark'), THEME_META_COLORS.dark)

    assert.equal(resolveTheme('light', true), 'light')
    assert.equal(resolveTheme('dark', false), 'dark')
    assert.equal(resolveTheme('system', true), 'dark')
    assert.equal(resolveTheme('system', false), 'light')

    const map = new Map<string, string>()
    const mockStorage = {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => {
            map.set(key, value)
        }
    }
    assert.equal(readStoredThemePreference(mockStorage), 'system')
    persistThemePreference('dark', mockStorage)
    assert.equal(map.get(THEME_STORAGE_KEY), 'dark')
    assert.equal(readStoredThemePreference(mockStorage), 'dark')
    map.set(THEME_STORAGE_KEY, 'unknown')
    assert.equal(readStoredThemePreference(mockStorage), 'system')

    const throwingStorage = {
        getItem: () => {
            throw new Error('blocked')
        },
        setItem: () => {
            throw new Error('quota')
        }
    }
    assert.equal(readStoredThemePreference(throwingStorage), 'system')
    assert.doesNotThrow(() => persistThemePreference('light', throwingStorage))
    assert.equal(readStoredThemePreference(null), 'system')
})

test('applyDocumentTheme updates data-theme, colorScheme, and theme-color meta tag', () => {
    const attrs: Record<string, string> = {}
    const metaAttrs: Record<string, string> = {}
    const rootEl = {
        getAttribute: (name: string) => attrs[name] ?? null,
        setAttribute: (name: string, value: string) => {
            attrs[name] = value
        },
        style: { colorScheme: '' }
    }
    const metaEl = {
        setAttribute: (name: string, value: string) => {
            metaAttrs[name] = value
        }
    }
    const mockDoc = {
        documentElement: rootEl,
        querySelector: (selector: string) => (selector === 'meta[name="theme-color"]' ? metaEl : null)
    } as unknown as Document

    applyDocumentTheme('dark', mockDoc)
    assert.equal(attrs['data-theme'], 'dark')
    assert.equal(rootEl.style.colorScheme, 'dark')
    assert.equal(metaAttrs['content'], THEME_META_COLORS.dark)

    applyDocumentTheme('light', mockDoc)
    assert.equal(attrs['data-theme'], 'light')
    assert.equal(rootEl.style.colorScheme, 'light')
    assert.equal(metaAttrs['content'], THEME_META_COLORS.light)

    assert.doesNotThrow(() => applyDocumentTheme('dark', null))
    assert.equal(getInitialResolvedTheme(), 'light')
})

test('ThemeProvider exposes preference and resolvedTheme to consumers', () => {
    const Probe: React.FC = () => {
        const optional = useOptionalTheme()
        const ctx = useTheme()
        return React.createElement(
            'div',
            {
                'data-has-opt': String(Boolean(optional)),
                'data-theme-pref': ctx.theme,
                'data-resolved': ctx.resolvedTheme
            }
        )
    }

    const fallbackHtml = ReactDOMServer.renderToStaticMarkup(React.createElement(Probe))
    assert.ok(fallbackHtml.includes('data-has-opt="false"'))
    assert.ok(fallbackHtml.includes('data-theme-pref="system"'))
    assert.ok(fallbackHtml.includes('data-resolved="light"'))

    const darkHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ThemeProvider, { defaultTheme: 'dark' }, React.createElement(Probe))
    )
    assert.ok(darkHtml.includes('data-has-opt="true"'))
    assert.ok(darkHtml.includes('data-theme-pref="dark"'))
    assert.ok(darkHtml.includes('data-resolved="dark"'))
})

test('UserSettingsModalContent renders System/Light/Dark radiogroup with active selection and system hint', () => {
    const user = makeUser()

    const darkHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            ThemeProvider,
            { defaultTheme: 'dark' },
            React.createElement(UserSettingsModalContent, {
                open: true,
                portal: false,
                userId: user.userId,
                user,
                contextUser: user,
                onClose: () => {},
                onSaved: () => {},
                onSignedOut: () => {}
            })
        )
    )
    assert.ok(darkHtml.includes('Appearance'))
    assert.ok(darkHtml.includes('role="radiogroup"'))
    assert.ok(darkHtml.includes('aria-label="Theme preference"'))
    assert.match(darkHtml, /role="radio"[^>]*aria-checked="true"[^>]*class="editor-bump-option selected"[^>]*>[\s\S]*?>Dark</)
    assert.equal(darkHtml.includes('Follows system preference'), false)

    const systemHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            ThemeProvider,
            { defaultTheme: 'system' },
            React.createElement(UserSettingsModalContent, {
                open: true,
                portal: false,
                userId: user.userId,
                user,
                contextUser: user,
                onClose: () => {},
                onSaved: () => {},
                onSignedOut: () => {}
            })
        )
    )
    assert.match(systemHtml, /role="radio"[^>]*aria-checked="true"[^>]*class="editor-bump-option selected"[^>]*>[\s\S]*?>System</)
    assert.ok(systemHtml.includes('Follows system preference (currently Light).'))
})

test('AppHeaderContent theme quick-toggle button and ProfileMenu toggle follow resolved theme', () => {
    const user = makeUser()

    const lightHeaderHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products' },
            React.createElement(
                ThemeProvider,
                { defaultTheme: 'light' },
                React.createElement(AppHeaderContent, {
                    pathname: '/products',
                    crumbs: buildBreadcrumbs('/products'),
                    user
                })
            )
        )
    )
    assert.ok(lightHeaderHtml.includes('app-header-theme-btn'))
    assert.ok(lightHeaderHtml.includes('aria-label="Switch to dark theme"'))

    const darkHeaderHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products' },
            React.createElement(
                ThemeProvider,
                { defaultTheme: 'dark' },
                React.createElement(AppHeaderContent, {
                    pathname: '/products',
                    crumbs: buildBreadcrumbs('/products'),
                    user
                })
            )
        )
    )
    assert.ok(darkHeaderHtml.includes('app-header-theme-btn'))
    assert.ok(darkHeaderHtml.includes('aria-label="Switch to light theme"'))

    const authHeaderHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/auth/email' },
            React.createElement(
                ThemeProvider,
                { defaultTheme: 'dark' },
                React.createElement(AppHeaderContent, {
                    pathname: '/auth/email',
                    crumbs: buildBreadcrumbs('/auth/email'),
                    user: null
                })
            )
        )
    )
    assert.equal(authHeaderHtml.includes('app-header-theme-btn'), false)

    const profileMenuSrc = readFrontendSrc('scripts', 'components', 'layout', 'ProfileMenu.tsx')
    const toggleMatches = profileMenuSrc.match(/themeContext\?\.toggleTheme\(\)/g) || []
    assert.equal(toggleMatches.length, 1, 'ProfileMenu should render the theme toggle once per menu')
})
