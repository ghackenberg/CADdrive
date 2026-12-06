import * as React from 'react'

export interface ToolbarOverflowTabItem {
    id: string
    label: React.ReactNode
    ariaLabel?: string
    title?: string
    icon?: React.ReactNode
    badge?: number | string
    disabled?: boolean
    active?: boolean
}

export interface ToolbarRegisteredTabsEntry {
    kind: 'tabs'
    element: HTMLElement
    ariaLabel: string
    items: ToolbarOverflowTabItem[]
    activeId?: string
    onChange?: (id: string, item: ToolbarOverflowTabItem) => void
}

export interface ToolbarRegisteredToggleEntry {
    kind: 'toggle'
    element: HTMLElement
    checked: boolean
    onChange: (checked: boolean) => void
    label?: React.ReactNode
    offLabel?: React.ReactNode
    onLabel?: React.ReactNode
    offIcon?: React.ReactNode
    onIcon?: React.ReactNode
    ariaLabel?: string
    title?: string
    disabled?: boolean
}

export type ToolbarRegisteredControlEntry =
    | ToolbarRegisteredTabsEntry
    | ToolbarRegisteredToggleEntry

export interface ToolbarOverflowContextValue {
    registerControl: (id: string, entry: ToolbarRegisteredControlEntry) => void
    unregisterControl: (id: string) => void
}

export const ToolbarOverflowContext = React.createContext<ToolbarOverflowContextValue | null>(null)
