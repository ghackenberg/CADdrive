import * as React from 'react'

export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'caddrive_theme'

export const THEME_PREFERENCE_ORDER: readonly ThemePreference[] = ['system', 'light', 'dark']

export const THEME_OPTION_LABELS: Record<ThemePreference, string> = {
    system: 'System',
    light: 'Light',
    dark: 'Dark'
}

export const THEME_META_COLORS: Record<ResolvedTheme, string> = {
    light: '#f6f8fa',
    dark: '#161b22'
}

export interface ThemeContextValue {
    theme: ThemePreference
    resolvedTheme: ResolvedTheme
    setTheme: (theme: ThemePreference) => void
    toggleTheme: () => void
}

export interface ThemeProviderProps {
    children?: React.ReactNode
    defaultTheme?: ThemePreference
}

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)'

const DEFAULT_THEME_CONTEXT: ThemeContextValue = {
    theme: 'system',
    resolvedTheme: 'light',
    setTheme: () => undefined,
    toggleTheme: () => undefined
}

export const ThemeContext = React.createContext<ThemeContextValue | undefined>(undefined)

export function isThemePreference(value: unknown): value is ThemePreference {
    return value === 'light' || value === 'dark' || value === 'system'
}

export function normalizeThemePreference(
    value: unknown,
    fallback: ThemePreference = 'system'
): ThemePreference {
    return isThemePreference(value) ? value : fallback
}

export function getNextThemePreference(current: ThemePreference): ThemePreference {
    const normalized = normalizeThemePreference(current)
    const idx = THEME_PREFERENCE_ORDER.indexOf(normalized)
    return THEME_PREFERENCE_ORDER[(idx + 1) % THEME_PREFERENCE_ORDER.length]
}

export function getResolvedThemeLabel(resolvedTheme: ResolvedTheme): string {
    return resolvedTheme === 'dark' ? 'Dark' : 'Light'
}

export function formatThemeLabel(
    theme: ThemePreference,
    resolvedTheme: ResolvedTheme
): string {
    const normalized = normalizeThemePreference(theme)
    if (normalized === 'system') {
        return `${THEME_OPTION_LABELS.system} (${getResolvedThemeLabel(resolvedTheme)})`
    }
    return THEME_OPTION_LABELS[normalized]
}

export function getThemeMetaColor(resolvedTheme: ResolvedTheme): string {
    return resolvedTheme === 'dark' ? THEME_META_COLORS.dark : THEME_META_COLORS.light
}

export function readStoredThemePreference(
    storage?: Pick<Storage, 'getItem'> | null
): ThemePreference {
    try {
        const targetStorage = storage === undefined
            ? (typeof localStorage !== 'undefined' ? localStorage : null)
            : storage
        if (!targetStorage) {
            return 'system'
        }
        return normalizeThemePreference(targetStorage.getItem(THEME_STORAGE_KEY))
    } catch {
        return 'system'
    }
}

export function persistThemePreference(
    preference: ThemePreference,
    storage?: Pick<Storage, 'setItem'> | null
): void {
    try {
        const targetStorage = storage === undefined
            ? (typeof localStorage !== 'undefined' ? localStorage : null)
            : storage
        if (!targetStorage) {
            return
        }
        targetStorage.setItem(THEME_STORAGE_KEY, preference)
    } catch {
        // Ignore storage errors (e.g. private browsing / quota)
    }
}

export function getSystemPrefersDark(): boolean {
    try {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return false
        }
        return Boolean(window.matchMedia(DARK_MEDIA_QUERY).matches)
    } catch {
        return false
    }
}

export function resolveTheme(
    preference: ThemePreference,
    systemPrefersDark: boolean = getSystemPrefersDark()
): ResolvedTheme {
    if (preference === 'dark') {
        return 'dark'
    }
    if (preference === 'light') {
        return 'light'
    }
    return systemPrefersDark ? 'dark' : 'light'
}

export function getInitialResolvedTheme(): ResolvedTheme {
    if (typeof document !== 'undefined') {
        const current = document.documentElement.getAttribute('data-theme')
        if (current === 'dark' || current === 'light') {
            return current
        }
    }
    return resolveTheme(readStoredThemePreference())
}

export function applyDocumentTheme(
    resolvedTheme: ResolvedTheme,
    doc?: Document | null
): void {
    const targetDoc = doc === undefined
        ? (typeof document !== 'undefined' ? document : null)
        : doc
    if (!targetDoc) {
        return
    }
    const root = targetDoc.documentElement
    if (root) {
        if (root.getAttribute('data-theme') !== resolvedTheme) {
            root.setAttribute('data-theme', resolvedTheme)
        }
        root.style.colorScheme = resolvedTheme
    }
    const meta = targetDoc.querySelector('meta[name="theme-color"]')
    if (meta) {
        meta.setAttribute('content', getThemeMetaColor(resolvedTheme))
    }
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({
    children,
    defaultTheme
}) => {
    const [theme, setThemeState] = React.useState<ThemePreference>(() => (
        defaultTheme !== undefined ? normalizeThemePreference(defaultTheme) : readStoredThemePreference()
    ))
    const [systemPrefersDark, setSystemPrefersDark] = React.useState<boolean>(() => getSystemPrefersDark())
    const themeRef = React.useRef<ThemePreference>(theme)
    themeRef.current = theme

    const resolvedTheme = React.useMemo<ResolvedTheme>(
        () => resolveTheme(theme, systemPrefersDark),
        [theme, systemPrefersDark]
    )

    React.useEffect(() => {
        applyDocumentTheme(resolvedTheme)
    }, [resolvedTheme])

    React.useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return undefined
        }
        let mediaQuery: MediaQueryList | null = null
        try {
            mediaQuery = window.matchMedia(DARK_MEDIA_QUERY)
        } catch {
            return undefined
        }
        if (!mediaQuery) {
            return undefined
        }
        setSystemPrefersDark(Boolean(mediaQuery.matches))

        const handleChange = (event?: Partial<MediaQueryListEvent>) => {
            const nextMatches = typeof event?.matches === 'boolean'
                ? event.matches
                : Boolean(mediaQuery?.matches)
            setSystemPrefersDark(nextMatches)
        }

        if (typeof mediaQuery.addEventListener === 'function') {
            mediaQuery.addEventListener('change', handleChange)
            return () => {
                mediaQuery?.removeEventListener('change', handleChange)
            }
        }
        if (typeof mediaQuery.addListener === 'function') {
            mediaQuery.addListener(handleChange)
            return () => {
                mediaQuery?.removeListener(handleChange)
            }
        }
        return undefined
    }, [])

    React.useEffect(() => {
        if (typeof window === 'undefined' || defaultTheme !== undefined) {
            return undefined
        }
        const handleStorage = (event: StorageEvent) => {
            if (event.key === THEME_STORAGE_KEY) {
                setThemeState(normalizeThemePreference(event.newValue))
            }
        }
        window.addEventListener('storage', handleStorage)
        return () => {
            window.removeEventListener('storage', handleStorage)
        }
    }, [defaultTheme])

    const setTheme = React.useCallback((next: ThemePreference) => {
        const normalized = normalizeThemePreference(next)
        themeRef.current = normalized
        setThemeState(normalized)
        persistThemePreference(normalized)
    }, [])

    const toggleTheme = React.useCallback(() => {
        const next = getNextThemePreference(themeRef.current)
        themeRef.current = next
        setThemeState(next)
        persistThemePreference(next)
    }, [])

    const value = React.useMemo<ThemeContextValue>(() => ({
        theme,
        resolvedTheme,
        setTheme,
        toggleTheme
    }), [theme, resolvedTheme, setTheme, toggleTheme])

    return React.createElement(ThemeContext.Provider, { value }, children)
}

export function useOptionalTheme(): ThemeContextValue | undefined {
    return React.useContext(ThemeContext)
}

export function useTheme(): ThemeContextValue {
    return React.useContext(ThemeContext) || DEFAULT_THEME_CONTEXT
}