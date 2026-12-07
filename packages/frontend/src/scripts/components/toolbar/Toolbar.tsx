import * as React from 'react'
import * as ReactDOM from 'react-dom'
import { NavLink } from 'react-router-dom'

import {
    ToolbarOverflowContext,
    ToolbarOverflowContextValue,
    ToolbarOverflowTabItem,
    ToolbarRegisteredControlEntry
} from './ToolbarOverflowContext'
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, MoreHorizontalIcon } from '../icons/EditorIcons'

const useIsomorphicLayoutEffect = typeof window !== 'undefined'
    ? React.useLayoutEffect
    : React.useEffect

const DEFAULT_MORE_TRIGGER_WIDTH = 44
const PORTAL_MENU_EDGE_MARGIN = 8
const PORTAL_MENU_CONTAINER_INSET = 4
const PORTAL_MENU_GAP = 4
const PORTAL_MENU_MAX_CAP_HEIGHT = 400
const PORTAL_MENU_BOUNDS_SELECTOR = [
    '.version-stage-pane',
    '.widget.live_model_stage',
    '.widget.overview_stage',
    '.sig-sidebar-body',
    '.sig-sidebar',
    '.border-layout-right',
    '.border-layout-left',
    '.border-layout-center',
    '.app-modal-body',
    '.app-modal-dialog',
    '[data-dropdown-bounds]'
].join(', ')

export type ToolbarRouteTarget = string | {
    pathname: string
    search?: string
    hash?: string
    state?: unknown
}

export interface ToolbarOverflowLayoutItem {
    index: number
    kind: 'item' | 'separator' | 'spacer'
    width: number
    priority?: number
}

export interface ToolbarOverflowComputeResult {
    hiddenIndices: number[]
    showMoreTrigger: boolean
    collapsedSpacerIndices: number[]
}

export interface PortalMenuRect {
    top: number
    left: number
    right: number
    bottom: number
    width: number
    height: number
}

export interface PortalMenuBounds {
    top: number
    left: number
    right: number
    bottom: number
}

export interface PortalMenuPosition {
    top: number
    left: number
    maxHeight: number
    placement: 'bottom' | 'top'
    maxWidth?: number
}

export interface ToolbarProps {
    label: string
    className?: string
    compact?: boolean
    embedded?: boolean
    children?: React.ReactNode
}

export interface ToolbarGroupProps {
    label?: string
    className?: string
    children?: React.ReactNode
}

export interface ToolbarButtonProps {
    label?: React.ReactNode
    children?: React.ReactNode
    icon?: React.ReactNode
    variant?: 'default' | 'primary' | 'success' | 'subtle' | 'info' | 'danger'
    active?: boolean
    activeTone?: 'default' | 'compare' | 'accent'
    pressed?: boolean
    expanded?: boolean
    ariaHaspopup?: React.AriaAttributes['aria-haspopup']
    disabled?: boolean
    to?: ToolbarRouteTarget
    href?: string
    download?: string
    target?: string
    rel?: string
    title?: string
    ariaLabel?: string
    className?: string
    onClick?: React.MouseEventHandler<HTMLElement>
}

export interface ToolbarSelectProps {
    value: string
    ariaLabel: string
    title?: string
    disabled?: boolean
    className?: string
    onChange: React.ChangeEventHandler<HTMLSelectElement>
    children?: React.ReactNode
}

export interface ToolbarDropdownActionItem {
    kind?: 'action'
    key: string
    label: React.ReactNode
    icon?: React.ReactNode
    to?: ToolbarRouteTarget
    href?: string
    download?: string
    target?: string
    rel?: string
    disabled?: boolean
    active?: boolean
    tone?: 'default' | 'danger'
    title?: string
    onSelect?: () => void
}

export interface ToolbarDropdownSeparatorItem {
    kind: 'separator'
    key: string
}

export type ToolbarDropdownItem = ToolbarDropdownActionItem | ToolbarDropdownSeparatorItem

export interface ToolbarDropdownProps {
    label: React.ReactNode
    icon?: React.ReactNode
    ariaLabel?: string
    title?: string
    menuLabel?: string
    variant?: 'default' | 'primary' | 'subtle'
    align?: 'left' | 'right'
    disabled?: boolean
    defaultOpen?: boolean
    className?: string
    items: ToolbarDropdownItem[]
}

export type ToolbarOverflowMenuEntry =
    | (ToolbarDropdownActionItem & { kind: 'action' })
    | {
        kind: 'radio' | 'checkbox'
        key: string
        label: React.ReactNode
        icon?: React.ReactNode
        checked: boolean
        disabled?: boolean
        title?: string
        onSelect?: () => void
    }
    | {
        kind: 'separator'
        key: string
    }
    | {
        kind: 'heading'
        key: string
        label: React.ReactNode
    }
    | {
        kind: 'info'
        key: string
        label: React.ReactNode
        title?: string
    }
    | {
        kind: 'control'
        key: string
        label?: React.ReactNode
        min?: number | string
        max?: number | string
        step?: number | string
        value?: number | string
        ariaLabel?: string
        disabled?: boolean
        onValueChange?: (value: number) => void
    }

export interface ExtractOverflowMenuEntriesOptions {
    elements: React.ReactNode[]
    domElements?: (HTMLElement | null | undefined)[]
    registeredControls?: ToolbarRegisteredControlEntry[]
}

function deduplicateSeparators(
    items: ToolbarOverflowLayoutItem[],
    hiddenItemSet: Set<number>,
    collapsedSpacerSet: Set<number>
): { keptSepIndices: number[]; droppedSepIndices: number[] } {
    const keptSepIndices: number[] = []
    const droppedSepIndices: number[] = []
    let hasVisibleItemSinceLastSep = false
    let pendingSepIndex: number | null = null

    for (const item of items) {
        if (item.kind === 'spacer') {
            if (collapsedSpacerSet.has(item.index)) {
                continue
            }
            continue
        }
        if (item.kind === 'item') {
            if (hiddenItemSet.has(item.index)) {
                continue
            }
            if (pendingSepIndex !== null) {
                keptSepIndices.push(pendingSepIndex)
                pendingSepIndex = null
            }
            hasVisibleItemSinceLastSep = true
            continue
        }
        if (!hasVisibleItemSinceLastSep || pendingSepIndex !== null) {
            droppedSepIndices.push(item.index)
        } else {
            pendingSepIndex = item.index
            hasVisibleItemSinceLastSep = false
        }
    }

    if (pendingSepIndex !== null) {
        droppedSepIndices.push(pendingSepIndex)
    }

    return { keptSepIndices, droppedSepIndices }
}

export function computeToolbarOverflowIndices(
    containerWidth: number,
    items: ToolbarOverflowLayoutItem[],
    gapPx = 0,
    moreTriggerWidth = DEFAULT_MORE_TRIGGER_WIDTH
): ToolbarOverflowComputeResult {
    if (items.length === 0) {
        return {
            hiddenIndices: [],
            showMoreTrigger: false,
            collapsedSpacerIndices: []
        }
    }

    const totalFitWidth = items.reduce(
        (sum, item) => sum + (item.kind === 'spacer' ? 0 : item.width),
        0
    ) + Math.max(0, items.length - 1) * gapPx

    if (totalFitWidth <= containerWidth + 0.5) {
        return {
            hiddenIndices: [],
            showMoreTrigger: false,
            collapsedSpacerIndices: []
        }
    }

    const spacers = items.filter(item => item.kind === 'spacer')
    const collapsedSpacerIndices = spacers.map(spacer => spacer.index).sort((a, b) => a - b)
    const collapsedSpacerSet = new Set(collapsedSpacerIndices)
    const emptyHiddenSet = new Set<number>()

    if (spacers.length > 0) {
        const { keptSepIndices, droppedSepIndices } = deduplicateSeparators(
            items,
            emptyHiddenSet,
            collapsedSpacerSet
        )
        const keptSepSet = new Set(keptSepIndices)
        const visibleWithoutSpacers = items.filter(
            item => item.kind === 'item' || (item.kind === 'separator' && keptSepSet.has(item.index))
        )
        const widthWithoutSpacers = visibleWithoutSpacers.reduce((sum, item) => sum + item.width, 0)
            + Math.max(0, visibleWithoutSpacers.length - 1) * gapPx

        if (widthWithoutSpacers <= containerWidth + 0.5) {
            return {
                hiddenIndices: droppedSepIndices.sort((a, b) => a - b),
                showMoreTrigger: false,
                collapsedSpacerIndices
            }
        }
    }

    const itemEntries = items.filter(item => item.kind === 'item')
    if (itemEntries.length === 0) {
        const { droppedSepIndices } = deduplicateSeparators(items, emptyHiddenSet, collapsedSpacerSet)
        return {
            hiddenIndices: droppedSepIndices.sort((a, b) => a - b),
            showMoreTrigger: false,
            collapsedSpacerIndices
        }
    }

    const removalOrder = [...itemEntries].sort((a, b) => {
        const priorityDiff = (a.priority ?? 0) - (b.priority ?? 0)
        if (priorityDiff !== 0) {
            return priorityDiff
        }
        return b.index - a.index
    })

    const hiddenItemSet = new Set<number>()
    const evaluateLayout = () => {
        const { keptSepIndices, droppedSepIndices } = deduplicateSeparators(
            items,
            hiddenItemSet,
            collapsedSpacerSet
        )
        const keptSepSet = new Set(keptSepIndices)
        const keptEntries = items.filter(
            item => (item.kind === 'item' && !hiddenItemSet.has(item.index))
                || (item.kind === 'separator' && keptSepSet.has(item.index))
        )
        const contentWidth = keptEntries.reduce((sum, item) => sum + item.width, 0)
        const keptCount = keptEntries.length
        const totalWidth = contentWidth + moreTriggerWidth + (keptCount > 0 ? keptCount * gapPx : 0)
        return { totalWidth, droppedSepIndices }
    }

    for (const candidate of removalOrder) {
        hiddenItemSet.add(candidate.index)
        const { totalWidth, droppedSepIndices } = evaluateLayout()
        if (totalWidth <= containerWidth + 0.5) {
            return {
                hiddenIndices: [...hiddenItemSet, ...droppedSepIndices].sort((a, b) => a - b),
                showMoreTrigger: true,
                collapsedSpacerIndices
            }
        }
    }

    const { droppedSepIndices } = evaluateLayout()
    return {
        hiddenIndices: [...hiddenItemSet, ...droppedSepIndices].sort((a, b) => a - b),
        showMoreTrigger: true,
        collapsedSpacerIndices
    }
}

export function computePortalMenuPosition(params: {
    triggerRect: PortalMenuRect
    menuWidth: number
    menuScrollHeight: number
    viewportWidth: number
    viewportHeight: number
    align?: 'left' | 'right'
    gap?: number
    edgeMargin?: number
    maxCapHeight?: number
    boundsRect?: PortalMenuBounds
}): PortalMenuPosition {
    const {
        triggerRect,
        menuWidth,
        menuScrollHeight,
        viewportWidth,
        viewportHeight,
        align = 'left',
        gap = PORTAL_MENU_GAP,
        edgeMargin = PORTAL_MENU_EDGE_MARGIN,
        maxCapHeight = PORTAL_MENU_MAX_CAP_HEIGHT,
        boundsRect
    } = params

    const vpLeft = edgeMargin
    const vpTop = edgeMargin
    const vpRight = Math.max(vpLeft, viewportWidth - edgeMargin)
    const vpBottom = Math.max(vpTop, viewportHeight - edgeMargin)

    let boundsLeft = vpLeft
    let boundsTop = vpTop
    let boundsRight = vpRight
    let boundsBottom = vpBottom

    if (boundsRect) {
        const clampedLeft = Math.max(vpLeft, boundsRect.left)
        const clampedTop = Math.max(vpTop, boundsRect.top)
        const clampedRight = Math.min(vpRight, boundsRect.right)
        const clampedBottom = Math.min(vpBottom, boundsRect.bottom)
        boundsLeft = clampedLeft
        boundsTop = clampedTop
        boundsRight = Math.max(clampedLeft, clampedRight)
        boundsBottom = Math.max(clampedTop, clampedBottom)
    }

    const boundsWidth = Math.max(0, boundsRight - boundsLeft)
    const boundsHeight = Math.max(0, boundsBottom - boundsTop)
    const spaceBelow = Math.max(0, boundsBottom - triggerRect.bottom - gap)
    const spaceAbove = Math.max(0, triggerRect.top - gap - boundsTop)
    const desiredHeight = Math.min(Math.max(menuScrollHeight || 0, 40), maxCapHeight)
    const openAbove = spaceBelow < desiredHeight && spaceAbove > spaceBelow

    let top: number
    let maxHeight: number
    let placement: 'bottom' | 'top'

    if (openAbove) {
        placement = 'top'
        maxHeight = Math.min(maxCapHeight, boundsHeight, spaceAbove)
        const targetHeight = menuScrollHeight > 0 ? menuScrollHeight : Math.min(desiredHeight, maxHeight)
        const actualHeight = Math.min(targetHeight, maxHeight)
        const maxTop = Math.max(boundsTop, boundsBottom - actualHeight)
        top = Math.min(Math.max(boundsTop, triggerRect.top - gap - actualHeight), maxTop)
    } else {
        placement = 'bottom'
        const availableBelow = spaceBelow > 0 ? spaceBelow : boundsHeight
        maxHeight = Math.min(maxCapHeight, boundsHeight, availableBelow)
        const targetHeight = menuScrollHeight > 0 ? menuScrollHeight : Math.min(desiredHeight, maxHeight)
        const actualHeight = Math.min(targetHeight, maxHeight)
        const maxTop = Math.max(boundsTop, boundsBottom - actualHeight)
        top = Math.min(Math.max(boundsTop, triggerRect.bottom + gap), maxTop)
    }

    const safeWidth = Math.max(0, Math.min(menuWidth, boundsWidth || menuWidth))
    const rawLeft = align === 'right' ? triggerRect.right - safeWidth : triggerRect.left
    const maxLeft = Math.max(boundsLeft, boundsRight - safeWidth)
    const left = Math.min(Math.max(boundsLeft, rawLeft), maxLeft)

    const result: PortalMenuPosition = {
        top: Math.round(top),
        left: Math.round(left),
        maxHeight: Math.round(maxHeight),
        placement
    }

    if (boundsRect) {
        result.maxWidth = Math.round(boundsWidth)
    }

    return result
}

export const ToolbarGroup: React.FC<ToolbarGroupProps> = ({
    label,
    className,
    children
}) => (
    <div
        className={['app-toolbar-group', className || ''].filter(Boolean).join(' ')}
        role='group'
        aria-label={label}
    >
        {children}
    </div>
)

export const ToolbarSeparator: React.FC<{ className?: string }> = ({ className }) => (
    <div
        className={['app-toolbar-separator', className || ''].filter(Boolean).join(' ')}
        role='separator'
        aria-orientation='vertical'
    />
)

export const ToolbarSpacer: React.FC<{ className?: string }> = ({ className }) => (
    <div
        className={['app-toolbar-spacer', className || ''].filter(Boolean).join(' ')}
        aria-hidden='true'
    />
)

export const ToolbarButton: React.FC<ToolbarButtonProps> = ({
    label,
    children,
    icon,
    variant = 'default',
    active = false,
    activeTone = 'default',
    pressed,
    expanded,
    ariaHaspopup,
    disabled = false,
    to,
    href,
    download,
    target,
    rel,
    title,
    ariaLabel,
    className,
    onClick
}) => {
    const activeClass = active
        ? (activeTone === 'compare'
            ? 'selected-compare'
            : activeTone === 'accent'
                ? 'selected'
                : 'is-active')
        : ''
    const classes = [
        'app-toolbar-btn',
        variant !== 'default' ? variant : '',
        activeClass,
        className || ''
    ].filter(Boolean).join(' ')

    const content = (
        <>
            {icon}
            {label !== undefined && label !== null && (
                <span className='app-toolbar-btn-label'>{label}</span>
            )}
            {children}
        </>
    )

    if (to && !disabled) {
        return (
            <NavLink
                to={to}
                className={classes}
                title={title}
                aria-label={ariaLabel}
                onClick={onClick as React.MouseEventHandler<HTMLAnchorElement>}
            >
                {content}
            </NavLink>
        )
    }

    if (href && !disabled) {
        return (
            <a
                href={href}
                download={download}
                target={target}
                rel={rel}
                className={classes}
                title={title}
                aria-label={ariaLabel}
                onClick={onClick as React.MouseEventHandler<HTMLAnchorElement>}
            >
                {content}
            </a>
        )
    }

    return (
        <button
            type='button'
            disabled={disabled}
            className={classes}
            title={title}
            aria-label={ariaLabel}
            aria-pressed={pressed}
            aria-expanded={expanded}
            aria-haspopup={ariaHaspopup}
            onClick={onClick as React.MouseEventHandler<HTMLButtonElement>}
        >
            {content}
        </button>
    )
}

export const ToolbarLink = ToolbarButton

export const ToolbarSelect: React.FC<ToolbarSelectProps> = ({
    value,
    ariaLabel,
    title,
    disabled = false,
    className,
    onChange,
    children
}) => (
    <select
        className={['app-toolbar-select', className || ''].filter(Boolean).join(' ')}
        value={value}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        onChange={onChange}
    >
        {children}
    </select>
)

function hasRenderableNode(value: React.ReactNode): boolean {
    return value !== undefined && value !== null && value !== false
}

function noop(): void {
    return undefined
}

function extractReactNodeText(node: React.ReactNode): string {
    if (node === null || node === undefined || typeof node === 'boolean') {
        return ''
    }
    if (typeof node === 'string' || typeof node === 'number') {
        return String(node)
    }
    if (Array.isArray(node)) {
        let out = ''
        for (let i = 0; i < node.length; i++) {
            const child = node[i]
            const piece = extractReactNodeText(child)
            if (!piece) {
                continue
            }
            if (
                out
                && !/\s$/.test(out)
                && !/^\s/.test(piece)
                && React.isValidElement(child)
                && React.isValidElement(node[i - 1])
            ) {
                out += ` ${piece}`
            } else {
                out += piece
            }
        }
        return out
    }
    if (React.isValidElement(node)) {
        const props = node.props as { children?: React.ReactNode }
        if (node.type === React.Fragment || typeof node.type === 'string') {
            return extractReactNodeText(props.children)
        }
    }
    return ''
}

function flattenToolbarReactChildren(children: React.ReactNode): React.ReactElement[] {
    const result: React.ReactElement[] = []
    const walk = (node: React.ReactNode) => {
        if (node === null || node === undefined || typeof node === 'boolean') {
            return
        }
        if (Array.isArray(node)) {
            for (const child of node) {
                walk(child)
            }
            return
        }
        if (!React.isValidElement(node)) {
            return
        }
        if (node.type === React.Fragment || node.type === ToolbarGroup) {
            const props = node.props as { children?: React.ReactNode }
            walk(props.children)
            return
        }
        result.push(node)
    }
    walk(children)
    return result
}

interface SignatureTabsLikeProps {
    ariaLabel: string
    items: ToolbarOverflowTabItem[]
    activeId?: string
    onChange?: (id: string, item: ToolbarOverflowTabItem) => void
}

interface ToggleSwitchLikeProps {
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

function getComponentDisplayName(type: unknown): string {
    if (typeof type === 'function' || (typeof type === 'object' && type !== null)) {
        const named = type as { displayName?: string; name?: string }
        return named.displayName || named.name || ''
    }
    return ''
}

function isSignatureTabsElement(element: React.ReactElement): boolean {
    if (element.type === ToolbarDropdown) {
        return false
    }
    const name = getComponentDisplayName(element.type)
    if (name === 'SignatureTabs' || name === 'SignatureTabList') {
        return true
    }
    const props = element.props as Record<string, unknown>
    return typeof element.type === 'function'
        && Array.isArray(props['items'])
        && typeof props['ariaLabel'] === 'string'
        && !('label' in props)
}

function isToggleSwitchElement(element: React.ReactElement): boolean {
    const name = getComponentDisplayName(element.type)
    if (name === 'ToggleSwitch') {
        return true
    }
    const props = element.props as Record<string, unknown>
    return typeof element.type === 'function'
        && typeof props['checked'] === 'boolean'
        && typeof props['onChange'] === 'function'
        && ('surface' in props || 'tone' in props || 'offLabel' in props || 'onLabel' in props || 'label' in props)
}

function collectSelectOptions(
    children: React.ReactNode,
    out: Array<{ value: string; label: React.ReactNode; disabled: boolean }>
): void {
    if (children === null || children === undefined || typeof children === 'boolean') {
        return
    }
    if (Array.isArray(children)) {
        for (const child of children) {
            collectSelectOptions(child, out)
        }
        return
    }
    if (!React.isValidElement(children)) {
        return
    }
    const props = children.props as {
        value?: string | number
        disabled?: boolean
        children?: React.ReactNode
    }
    if (children.type === 'option') {
        const textLabel = extractReactNodeText(props.children).trim()
        const value = props.value !== undefined ? String(props.value) : textLabel
        out.push({
            value,
            label: props.children !== undefined && props.children !== null ? props.children : value,
            disabled: Boolean(props.disabled)
        })
        return
    }
    if (children.type === React.Fragment || children.type === 'optgroup') {
        collectSelectOptions(props.children, out)
    }
}

function appendTabsEntries(
    entries: ToolbarOverflowMenuEntry[],
    baseKey: string,
    tabs: SignatureTabsLikeProps
): void {
    if (tabs.items.length === 0) {
        return
    }
    entries.push({ kind: 'separator', key: `${baseKey}-pre-sep` })
    if (tabs.ariaLabel) {
        entries.push({ kind: 'heading', key: `${baseKey}-heading`, label: tabs.ariaLabel })
    }
    for (const item of tabs.items) {
        const isSelected = item.active !== undefined ? item.active : item.id === tabs.activeId
        const rawLabel = hasRenderableNode(item.label)
            ? item.label
            : (item.ariaLabel || item.title || item.id)
        const resolvedLabel = hasRenderableNode(item.badge) && item.badge !== ''
            ? <>{rawLabel} <span className='badge'>{item.badge}</span></>
            : rawLabel
        entries.push({
            kind: 'radio',
            key: `${baseKey}-tab-${item.id}`,
            label: resolvedLabel,
            icon: item.icon,
            checked: isSelected,
            disabled: item.disabled,
            title: item.title,
            onSelect: () => {
                if (!item.disabled) {
                    tabs.onChange?.(item.id, item)
                }
            }
        })
    }
    entries.push({ kind: 'separator', key: `${baseKey}-post-sep` })
}

function appendToggleEntries(
    entries: ToolbarOverflowMenuEntry[],
    baseKey: string,
    toggle: ToggleSwitchLikeProps
): void {
    const isDualMode = hasRenderableNode(toggle.offLabel) || hasRenderableNode(toggle.onLabel)
    if (isDualMode) {
        entries.push({ kind: 'separator', key: `${baseKey}-pre-sep` })
        const headingLabel = toggle.ariaLabel || toggle.title
        if (headingLabel) {
            entries.push({ kind: 'heading', key: `${baseKey}-heading`, label: headingLabel })
        }
        entries.push({
            kind: 'radio',
            key: `${baseKey}-off`,
            label: hasRenderableNode(toggle.offLabel) ? toggle.offLabel : 'Off',
            icon: toggle.offIcon,
            checked: !toggle.checked,
            disabled: toggle.disabled,
            onSelect: () => {
                if (!toggle.disabled && toggle.checked) {
                    toggle.onChange(false)
                }
            }
        })
        entries.push({
            kind: 'radio',
            key: `${baseKey}-on`,
            label: hasRenderableNode(toggle.onLabel) ? toggle.onLabel : 'On',
            icon: toggle.onIcon,
            checked: toggle.checked,
            disabled: toggle.disabled,
            onSelect: () => {
                if (!toggle.disabled && !toggle.checked) {
                    toggle.onChange(true)
                }
            }
        })
        entries.push({ kind: 'separator', key: `${baseKey}-post-sep` })
        return
    }

    const singleLabel = hasRenderableNode(toggle.label)
        ? toggle.label
        : (toggle.ariaLabel || toggle.title || 'Toggle')
    entries.push({
        kind: 'checkbox',
        key: `${baseKey}-toggle`,
        label: singleLabel,
        icon: toggle.checked ? toggle.onIcon : toggle.offIcon,
        checked: toggle.checked,
        disabled: toggle.disabled,
        title: toggle.title,
        onSelect: () => {
            if (!toggle.disabled) {
                toggle.onChange(!toggle.checked)
            }
        }
    })
}

const STATUS_PILL_CLASS_RE = /\b(?:editor-autosave-pill|editor-grid-readout|editor-placement-pill|editor-selection-badge|uvr-selection-tier|badge)\b/

function cleanOverflowMenuEntries(rawEntries: ToolbarOverflowMenuEntry[]): ToolbarOverflowMenuEntry[] {
    const withoutOrphanHeadings: ToolbarOverflowMenuEntry[] = []
    for (let i = 0; i < rawEntries.length; i++) {
        const entry = rawEntries[i]
        if (entry.kind === 'heading') {
            let hasContentAfterHeading = false
            for (let j = i + 1; j < rawEntries.length; j++) {
                const next = rawEntries[j]
                if (next.kind === 'separator' || next.kind === 'heading') {
                    break
                }
                hasContentAfterHeading = true
                break
            }
            if (!hasContentAfterHeading) {
                continue
            }
        }
        withoutOrphanHeadings.push(entry)
    }

    const result: ToolbarOverflowMenuEntry[] = []
    for (const entry of withoutOrphanHeadings) {
        if (entry.kind === 'separator') {
            if (result.length === 0 || result[result.length - 1].kind === 'separator') {
                continue
            }
        }
        result.push(entry)
    }
    while (result.length > 0 && result[result.length - 1].kind === 'separator') {
        result.pop()
    }
    return result
}

function extractEntriesFromDomFallback(
    domEl: HTMLElement,
    baseKey: string,
    registeredControls: ToolbarRegisteredControlEntry[],
    out: ToolbarOverflowMenuEntry[]
): void {
    const matchedControl = registeredControls.find(
        reg => reg.element === domEl || domEl.contains(reg.element)
    )
    if (matchedControl) {
        if (matchedControl.kind === 'tabs') {
            appendTabsEntries(out, baseKey, matchedControl)
        } else {
            appendToggleEntries(out, baseKey, matchedControl)
        }
        return
    }

    if (domEl.classList.contains('app-toolbar-spacer')) {
        return
    }
    if (domEl.classList.contains('app-toolbar-separator')) {
        out.push({ kind: 'separator', key: baseKey })
        return
    }

    const tag = domEl.tagName.toUpperCase()
    if (tag === 'BUTTON' || tag === 'A') {
        const className = domEl.className || ''
        const label = (domEl.textContent || '').trim()
            || domEl.getAttribute('aria-label')
            || domEl.getAttribute('title')
            || 'Action'
        const disabled = domEl.hasAttribute('disabled')
        const active = domEl.getAttribute('aria-pressed') === 'true'
            || /\b(active|is-active|selected|selected-compare)\b/.test(className)
        const tone = /\bdanger\b/.test(className) ? 'danger' : 'default'
        const href = tag === 'A' ? (domEl.getAttribute('href') || undefined) : undefined
        out.push({
            kind: 'action',
            key: baseKey,
            label,
            href,
            disabled,
            active,
            tone,
            title: domEl.getAttribute('title') || undefined,
            onSelect: () => {
                if (!disabled) {
                    domEl.click()
                }
            }
        })
        return
    }

    if (tag === 'SELECT') {
        const selectEl = domEl as HTMLSelectElement
        const headingLabel = selectEl.getAttribute('aria-label') || selectEl.getAttribute('title') || 'Select'
        out.push({ kind: 'separator', key: `${baseKey}-pre-sep` })
        out.push({ kind: 'heading', key: `${baseKey}-heading`, label: headingLabel })
        Array.from(selectEl.options).forEach((opt, optIdx) => {
            out.push({
                kind: 'radio',
                key: `${baseKey}-opt-${optIdx}`,
                label: opt.textContent || opt.value,
                checked: opt.selected,
                disabled: selectEl.disabled || opt.disabled,
                onSelect: () => {
                    if (!selectEl.disabled && !opt.disabled) {
                        selectEl.value = opt.value
                        selectEl.dispatchEvent(new Event('change', { bubbles: true }))
                    }
                }
            })
        })
        out.push({ kind: 'separator', key: `${baseKey}-post-sep` })
        return
    }

    if (tag === 'INPUT' && (domEl as HTMLInputElement).type === 'range') {
        const inputEl = domEl as HTMLInputElement
        const label = inputEl.getAttribute('aria-label') || inputEl.getAttribute('title') || 'Slider'
        out.push({
            kind: 'control',
            key: baseKey,
            label,
            min: inputEl.min,
            max: inputEl.max,
            step: inputEl.step || undefined,
            value: inputEl.value,
            ariaLabel: label,
            disabled: inputEl.disabled,
            onValueChange: nextVal => {
                inputEl.value = String(nextVal)
                inputEl.dispatchEvent(new Event('input', { bubbles: true }))
                inputEl.dispatchEvent(new Event('change', { bubbles: true }))
            }
        })
        return
    }

    const childControls = Array.from(domEl.children) as HTMLElement[]
    if (childControls.some(child => ['BUTTON', 'A', 'INPUT', 'SELECT'].includes(child.tagName.toUpperCase()))) {
        out.push({ kind: 'separator', key: `${baseKey}-pre-sep` })
        childControls.forEach((child, idx) => {
            extractEntriesFromDomFallback(child, `${baseKey}-ch-${idx}`, registeredControls, out)
        })
        out.push({ kind: 'separator', key: `${baseKey}-post-sep` })
        return
    }

    const text = (domEl.textContent || '').trim()
    if (text) {
        out.push({
            kind: 'info',
            key: baseKey,
            label: text,
            title: domEl.getAttribute('title') || undefined
        })
    }
}

export function extractOverflowMenuEntries(
    options: ExtractOverflowMenuEntriesOptions
): ToolbarOverflowMenuEntry[] {
    const { elements, domElements = [], registeredControls = [] } = options
    const entries: ToolbarOverflowMenuEntry[] = []

    const extractFromReactNode = (
        node: React.ReactNode,
        domEl: HTMLElement | null | undefined,
        baseKey: string
    ): void => {
        if (node === null || node === undefined || typeof node === 'boolean') {
            if (domEl) {
                extractEntriesFromDomFallback(domEl, baseKey, registeredControls, entries)
            }
            return
        }

        if (Array.isArray(node)) {
            node.forEach((child, idx) => extractFromReactNode(child, undefined, `${baseKey}-arr-${idx}`))
            return
        }

        if (!React.isValidElement(node)) {
            const text = String(node).trim()
            if (text) {
                entries.push({ kind: 'info', key: baseKey, label: text })
            }
            return
        }

        if (node.type === React.Fragment || node.type === ToolbarGroup) {
            const fragProps = node.props as { children?: React.ReactNode }
            extractFromReactNode(fragProps.children, undefined, `${baseKey}-frag`)
            return
        }

        if (node.type === ToolbarSpacer) {
            return
        }

        if (node.type === ToolbarSeparator) {
            entries.push({ kind: 'separator', key: baseKey })
            return
        }

        if (node.type === ToolbarButton) {
            const props = node.props as ToolbarButtonProps
            const hasPrimaryLabel = hasRenderableNode(props.label)
            const hasExtraChildren = hasRenderableNode(props.children)
            const resolvedLabel: React.ReactNode = hasPrimaryLabel
                ? (hasExtraChildren ? <>{props.label} {props.children}</> : props.label)
                : (props.ariaLabel || props.title || (hasExtraChildren ? props.children : null) || 'Action')

            entries.push({
                kind: 'action',
                key: baseKey,
                label: resolvedLabel,
                icon: props.icon,
                to: props.to,
                href: props.href,
                download: props.download,
                target: props.target,
                rel: props.rel,
                disabled: Boolean(props.disabled),
                active: Boolean(props.active || props.pressed),
                tone: props.variant === 'danger' ? 'danger' : 'default',
                title: props.title,
                onSelect: () => {
                    if (!props.disabled && props.onClick) {
                        const target = (domEl || {}) as HTMLElement
                        props.onClick({
                            preventDefault: noop,
                            stopPropagation: noop,
                            currentTarget: target,
                            target
                        } as unknown as React.MouseEvent<HTMLElement>)
                    }
                }
            })
            return
        }

        if (node.type === ToolbarDropdown) {
            const props = node.props as ToolbarDropdownProps
            const headingLabel = props.ariaLabel || props.label || 'Actions'
            entries.push({ kind: 'separator', key: `${baseKey}-pre-sep` })
            entries.push({ kind: 'heading', key: `${baseKey}-heading`, label: headingLabel })
            for (const item of props.items) {
                if (item.kind === 'separator') {
                    entries.push({ kind: 'separator', key: `${baseKey}-${item.key}` })
                } else {
                    entries.push({
                        ...item,
                        kind: 'action',
                        key: `${baseKey}-${item.key}`
                    })
                }
            }
            entries.push({ kind: 'separator', key: `${baseKey}-post-sep` })
            return
        }

        if (node.type === ToolbarSelect) {
            const props = node.props as ToolbarSelectProps
            const opts: Array<{ value: string; label: React.ReactNode; disabled: boolean }> = []
            collectSelectOptions(props.children, opts)
            entries.push({ kind: 'separator', key: `${baseKey}-pre-sep` })
            entries.push({
                kind: 'heading',
                key: `${baseKey}-heading`,
                label: props.ariaLabel || props.title || 'Select'
            })
            opts.forEach((opt, optIdx) => {
                entries.push({
                    kind: 'radio',
                    key: `${baseKey}-opt-${optIdx}-${opt.value}`,
                    label: opt.label,
                    checked: opt.value === String(props.value),
                    disabled: Boolean(props.disabled || opt.disabled),
                    onSelect: () => {
                        if (!props.disabled && !opt.disabled) {
                            const synthTarget = { value: opt.value } as HTMLSelectElement
                            props.onChange({
                                target: synthTarget,
                                currentTarget: synthTarget
                            } as React.ChangeEvent<HTMLSelectElement>)
                        }
                    }
                })
            })
            entries.push({ kind: 'separator', key: `${baseKey}-post-sep` })
            return
        }

        if (isSignatureTabsElement(node)) {
            appendTabsEntries(entries, baseKey, node.props as SignatureTabsLikeProps)
            return
        }

        if (isToggleSwitchElement(node)) {
            appendToggleEntries(entries, baseKey, node.props as ToggleSwitchLikeProps)
            return
        }

        const customProps = node.props as Record<string, unknown>
        if (typeof node.type === 'function' && typeof customProps['onSelectMaterial'] === 'function') {
            const swatchLabel = typeof customProps['label'] === 'string' && customProps['label']
                ? customProps['label']
                : 'Color'
            const selectedMaterial = customProps['selectedMaterial'] as { name?: string; userData?: { code?: unknown } } | undefined
            const availableMaterials = Array.isArray(customProps['availableMaterials'])
                ? (customProps['availableMaterials'] as Array<{ name?: string; userData?: { code?: unknown } }>)
                : []
            const onSelectMaterial = customProps['onSelectMaterial'] as (
                mat: { name?: string; userData?: { code?: unknown } },
                event: React.MouseEvent
            ) => void
            if (availableMaterials.length > 0) {
                entries.push({ kind: 'separator', key: `${baseKey}-pre-sep` })
                entries.push({ kind: 'heading', key: `${baseKey}-heading`, label: swatchLabel })
                availableMaterials.slice(0, 12).forEach((mat, idx) => {
                    const code = mat.userData?.code
                    const matName = mat.name ? mat.name.trim() : String(code ?? idx)
                    const isSelected = Boolean(
                        selectedMaterial && code !== undefined && code === selectedMaterial.userData?.code
                    )
                    entries.push({
                        kind: 'radio',
                        key: `${baseKey}-mat-${String(code ?? idx)}`,
                        label: matName,
                        checked: isSelected,
                        onSelect: () => {
                            onSelectMaterial(mat, {
                                preventDefault: noop,
                                stopPropagation: noop
                            } as unknown as React.MouseEvent)
                        }
                    })
                })
                entries.push({ kind: 'separator', key: `${baseKey}-post-sep` })
            } else {
                const activeName = selectedMaterial?.name ? selectedMaterial.name.trim() : swatchLabel
                entries.push({
                    kind: 'info',
                    key: `${baseKey}-swatch-info`,
                    label: `${swatchLabel}: ${activeName}`
                })
            }
            return
        }

        if (domEl) {
            const matchedControl = registeredControls.find(
                reg => reg.element === domEl || domEl.contains(reg.element)
            )
            if (matchedControl) {
                if (matchedControl.kind === 'tabs') {
                    appendTabsEntries(entries, baseKey, matchedControl)
                } else {
                    appendToggleEntries(entries, baseKey, matchedControl)
                }
                return
            }
        }

        if (node.type === 'button' || node.type === 'a') {
            const props = node.props as {
                children?: React.ReactNode
                className?: string
                disabled?: boolean
                title?: string
                href?: string
                download?: string
                target?: string
                rel?: string
                onClick?: React.MouseEventHandler<HTMLElement>
                'aria-label'?: string
                'aria-pressed'?: boolean | 'true' | 'false'
            }
            const className = props.className || ''
            const textLabel = extractReactNodeText(props.children).trim()
            const resolvedLabel = textLabel || props['aria-label'] || props.title || 'Action'
            const isActive = props['aria-pressed'] === true
                || props['aria-pressed'] === 'true'
                || /\b(active|is-active|selected|selected-compare)\b/.test(className)
            const tone = /\bdanger\b/.test(className) ? 'danger' : 'default'

            entries.push({
                kind: 'action',
                key: baseKey,
                label: resolvedLabel,
                href: node.type === 'a' ? props.href : undefined,
                download: props.download,
                target: props.target,
                rel: props.rel,
                disabled: Boolean(props.disabled),
                active: isActive,
                tone,
                title: props.title,
                onSelect: () => {
                    if (!props.disabled && props.onClick) {
                        const target = (domEl || {}) as HTMLElement
                        props.onClick({
                            preventDefault: noop,
                            stopPropagation: noop,
                            currentTarget: target,
                            target
                        } as unknown as React.MouseEvent<HTMLElement>)
                    }
                }
            })
            return
        }

        if (node.type === 'input') {
            const props = node.props as {
                type?: string
                min?: number | string
                max?: number | string
                step?: number | string
                value?: number | string
                disabled?: boolean
                title?: string
                onChange?: React.ChangeEventHandler<HTMLInputElement>
                'aria-label'?: string
            }
            if (props.type === 'range') {
                const label = props['aria-label'] || props.title || 'Adjust value'
                entries.push({
                    kind: 'control',
                    key: baseKey,
                    label,
                    min: props.min,
                    max: props.max,
                    step: props.step,
                    value: props.value,
                    ariaLabel: props['aria-label'] || props.title,
                    disabled: Boolean(props.disabled),
                    onValueChange: nextValue => {
                        if (!props.disabled && props.onChange) {
                            const synthTarget = { value: String(nextValue) } as HTMLInputElement
                            props.onChange({
                                target: synthTarget,
                                currentTarget: synthTarget
                            } as React.ChangeEvent<HTMLInputElement>)
                        }
                    }
                })
            }
            return
        }

        if (typeof node.type === 'string') {
            const props = node.props as {
                className?: string
                role?: string
                title?: string
                children?: React.ReactNode
            }
            const className = props.className || ''
            if (className.includes('app-toolbar-spacer')) {
                return
            }
            if (className.includes('app-toolbar-separator')) {
                entries.push({ kind: 'separator', key: baseKey })
                return
            }

            const childList = React.Children.toArray(props.children)
            const containsStructuredControl = childList.some(child => {
                if (!React.isValidElement(child)) {
                    return false
                }
                return isSignatureTabsElement(child)
                    || isToggleSwitchElement(child)
                    || child.type === ToolbarButton
                    || child.type === ToolbarDropdown
                    || child.type === ToolbarSelect
                    || child.type === 'button'
                    || child.type === 'a'
                    || child.type === 'input'
            })

            if (containsStructuredControl) {
                if (className.includes('merge-bottom-stepper') || className.includes('editor-placement-pill')) {
                    entries.push({ kind: 'separator', key: `${baseKey}-pre-sep` })
                }
                childList.forEach((child, childIdx) => {
                    if (React.isValidElement(child)) {
                        extractFromReactNode(child, undefined, `${baseKey}-ch-${childIdx}`)
                    } else if (typeof child === 'string' || typeof child === 'number') {
                        const text = String(child).trim()
                        if (text) {
                            entries.push({ kind: 'info', key: `${baseKey}-txt-${childIdx}`, label: text })
                        }
                    }
                })
                if (className.includes('merge-bottom-stepper') || className.includes('editor-placement-pill')) {
                    entries.push({ kind: 'separator', key: `${baseKey}-post-sep` })
                }
                return
            }

            if (STATUS_PILL_CLASS_RE.test(className) || props.role === 'status') {
                const text = extractReactNodeText(props.children).trim()
                if (text) {
                    entries.push({
                        kind: 'info',
                        key: baseKey,
                        label: text,
                        title: props.title
                    })
                }
                return
            }

            const text = extractReactNodeText(props.children).trim()
            if (text) {
                entries.push({
                    kind: 'info',
                    key: baseKey,
                    label: text,
                    title: props.title
                })
            }
            return
        }

        if (domEl) {
            extractEntriesFromDomFallback(domEl, baseKey, registeredControls, entries)
        }
    }

    const total = Math.max(elements.length, domElements.length)
    for (let i = 0; i < total; i++) {
        const element = i < elements.length ? elements[i] : undefined
        const domEl = i < domElements.length ? domElements[i] : undefined
        extractFromReactNode(element, domEl, `overflow-${i}`)
    }

    return cleanOverflowMenuEntries(entries)
}

function getEnclosingBoundsRect(
    triggerEl: HTMLElement | null,
    triggerRect: PortalMenuRect,
    viewportWidth: number,
    viewportHeight: number,
    edgeMargin: number
): { bounds?: PortalMenuBounds; containers: HTMLElement[] } {
    const containers: HTMLElement[] = []
    let bounds: PortalMenuBounds | undefined
    let cur = triggerEl?.parentElement ?? null
    while (cur && cur.tagName?.toUpperCase() !== 'BODY' && cur.tagName?.toUpperCase() !== 'HTML') {
        if (typeof cur.matches === 'function' && cur.matches(PORTAL_MENU_BOUNDS_SELECTOR)) {
            const rect = cur.getBoundingClientRect()
            if (rect.width > 0 && rect.height > triggerRect.height + 16) {
                containers.push(cur)
                const inset = Math.min(edgeMargin, PORTAL_MENU_CONTAINER_INSET)
                const insetLeft = Math.max(edgeMargin, rect.left + inset)
                const insetTop = Math.max(edgeMargin, rect.top + inset)
                const insetRight = Math.min(viewportWidth - edgeMargin, rect.right - inset)
                const insetBottom = Math.min(viewportHeight - edgeMargin, rect.bottom - inset)
                if (insetRight > insetLeft && insetBottom > insetTop) {
                    bounds = bounds
                        ? {
                            top: Math.max(bounds.top, insetTop),
                            left: Math.max(bounds.left, insetLeft),
                            right: Math.min(bounds.right, insetRight),
                            bottom: Math.min(bounds.bottom, insetBottom)
                        }
                        : {
                            top: insetTop,
                            left: insetLeft,
                            right: insetRight,
                            bottom: insetBottom
                        }
                }
            }
        }
        cur = cur.parentElement
    }
    return { bounds, containers }
}

interface ToolbarMenuPopupProps {
    open: boolean
    entries: ToolbarOverflowMenuEntry[]
    menuLabel: string
    align: 'left' | 'right'
    containerRef: React.RefObject<HTMLDivElement>
    triggerRef: React.RefObject<HTMLButtonElement>
    onClose: (restoreFocus?: boolean) => void
}

const ToolbarMenuPopup: React.FC<ToolbarMenuPopupProps> = ({
    open,
    entries,
    menuLabel,
    align,
    containerRef,
    triggerRef,
    onClose
}) => {
    const menuRef = React.useRef<HTMLDivElement>(null)
    const listRef = React.useRef<HTMLDivElement>(null)
    const upButtonRef = React.useRef<HTMLButtonElement>(null)
    const downButtonRef = React.useRef<HTMLButtonElement>(null)
    const holdTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
    const holdIntervalRef = React.useRef<ReturnType<typeof setInterval> | null>(null)
    const holdCleanupRef = React.useRef<(() => void) | null>(null)
    const holdTriggeredRef = React.useRef(false)

    const canUsePortal = typeof document !== 'undefined' && Boolean(document.body)
    const [portalPosition, setPortalPosition] = React.useState<PortalMenuPosition>({
        top: 0,
        left: 0,
        maxHeight: PORTAL_MENU_MAX_CAP_HEIGHT,
        placement: 'bottom'
    })
    const [scrollState, setScrollState] = React.useState({
        hasOverflow: false,
        canScrollUp: false,
        canScrollDown: false
    })

    const stopHoldScroll = React.useCallback(() => {
        if (holdTimeoutRef.current !== null) {
            globalThis.clearTimeout(holdTimeoutRef.current)
            holdTimeoutRef.current = null
        }
        if (holdIntervalRef.current !== null) {
            globalThis.clearInterval(holdIntervalRef.current)
            holdIntervalRef.current = null
        }
        if (holdCleanupRef.current) {
            const cleanup = holdCleanupRef.current
            holdCleanupRef.current = null
            cleanup()
        }
    }, [])

    React.useEffect(() => stopHoldScroll, [stopHoldScroll])

    const syncScrollState = React.useCallback(() => {
        const listEl = listRef.current
        const menuEl = menuRef.current
        if (!listEl || !menuEl) {
            return
        }
        const clientHeight = listEl.clientHeight || 0
        const scrollHeight = listEl.scrollHeight || 0
        const scrollTop = listEl.scrollTop || 0
        const canUp = scrollTop > 1
        const canDown = clientHeight > 0 && scrollTop + clientHeight < scrollHeight - 1

        setScrollState(prev => {
            let nextOverflow = prev.hasOverflow
            if (!clientHeight || !scrollHeight) {
                nextOverflow = false
            } else if (!prev.hasOverflow) {
                nextOverflow = scrollHeight > clientHeight + 1
            } else {
                const upHeight = upButtonRef.current?.offsetHeight || 0
                const downHeight = downButtonRef.current?.offsetHeight || 0
                const arrowsHeight = upHeight + downHeight
                if (arrowsHeight > 0 && (menuEl.offsetHeight || 0) > 0) {
                    const chromeHeight = Math.max(0, menuEl.offsetHeight - clientHeight - arrowsHeight)
                    const availableHeight = canUsePortal
                        ? portalPosition.maxHeight
                        : (menuEl.clientHeight || portalPosition.maxHeight)
                    nextOverflow = scrollHeight + chromeHeight > availableHeight - 1
                } else {
                    nextOverflow = scrollHeight > clientHeight + 1
                }
            }

            if (!nextOverflow && scrollTop > 0) {
                listEl.scrollTop = 0
            }

            const nextCanUp = nextOverflow && canUp
            const nextCanDown = nextOverflow && canDown
            if (
                prev.hasOverflow === nextOverflow
                && prev.canScrollUp === nextCanUp
                && prev.canScrollDown === nextCanDown
            ) {
                return prev
            }
            return {
                hasOverflow: nextOverflow,
                canScrollUp: nextCanUp,
                canScrollDown: nextCanDown
            }
        })
    }, [canUsePortal, portalPosition.maxHeight])

    const scrollMenuBy = React.useCallback((direction: -1 | 1) => {
        const listEl = listRef.current
        if (!listEl) {
            return
        }
        const clientHeight = listEl.clientHeight || 0
        const scrollHeight = listEl.scrollHeight || 0
        const maxScrollTop = Math.max(0, scrollHeight - clientHeight)
        const step = Math.max(36, Math.round((clientHeight || 120) * 0.65))
        const currentTop = listEl.scrollTop || 0
        const nextTop = Math.max(0, Math.min(maxScrollTop, currentTop + direction * step))
        if (typeof listEl.scrollTo === 'function') {
            listEl.scrollTo({ top: nextTop, behavior: 'smooth' })
        } else {
            listEl.scrollTop = nextTop
        }
        setScrollState(prev => {
            if (!prev.hasOverflow) {
                return prev
            }
            const canUp = nextTop > 1
            const canDown = clientHeight > 0 && nextTop + clientHeight < scrollHeight - 1
            if (prev.canScrollUp === canUp && prev.canScrollDown === canDown) {
                return prev
            }
            return { ...prev, canScrollUp: canUp, canScrollDown: canDown }
        })
    }, [])

    const startHoldScroll = React.useCallback((direction: -1 | 1) => {
        stopHoldScroll()
        holdTriggeredRef.current = false
        if (typeof window === 'undefined') {
            return
        }
        const handleWindowPointerEnd = () => {
            stopHoldScroll()
        }
        window.addEventListener('pointerup', handleWindowPointerEnd)
        window.addEventListener('pointercancel', handleWindowPointerEnd)
        holdCleanupRef.current = () => {
            window.removeEventListener('pointerup', handleWindowPointerEnd)
            window.removeEventListener('pointercancel', handleWindowPointerEnd)
        }

        holdTimeoutRef.current = globalThis.setTimeout(() => {
            holdTriggeredRef.current = true
            scrollMenuBy(direction)
            holdIntervalRef.current = globalThis.setInterval(() => {
                const listEl = listRef.current
                if (!listEl) {
                    stopHoldScroll()
                    return
                }
                const maxScrollTop = Math.max(0, (listEl.scrollHeight || 0) - (listEl.clientHeight || 0))
                if (
                    (direction < 0 && (listEl.scrollTop || 0) <= 1)
                    || (direction > 0 && (listEl.scrollTop || 0) >= maxScrollTop - 1)
                ) {
                    stopHoldScroll()
                    return
                }
                scrollMenuBy(direction)
            }, 90)
        }, 350)
    }, [scrollMenuBy, stopHoldScroll])

    const updatePosition = React.useCallback(() => {
        if (!canUsePortal || !triggerRef.current || !menuRef.current) {
            return
        }
        const triggerEl = triggerRef.current
        const triggerRect = triggerEl.getBoundingClientRect()
        const menuEl = menuRef.current
        const listEl = listRef.current
        const menuRect = menuEl.getBoundingClientRect()
        const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 1024
        const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 768
        const { bounds: boundsRect } = getEnclosingBoundsRect(
            triggerEl,
            triggerRect,
            viewportWidth,
            viewportHeight,
            PORTAL_MENU_EDGE_MARGIN
        )
        const chromeHeight = (listEl && listEl.clientHeight > 0 && menuEl.offsetHeight > 0)
            ? Math.max(0, menuEl.offsetHeight - listEl.clientHeight)
            : 0
        const arrowsHeight = (upButtonRef.current?.offsetHeight || 0) + (downButtonRef.current?.offsetHeight || 0)
        const baseChromeHeight = Math.max(0, chromeHeight - arrowsHeight)
        const naturalScrollHeight = (listEl && listEl.scrollHeight > 0 && chromeHeight > 0)
            ? listEl.scrollHeight + baseChromeHeight
            : Math.max(menuEl.scrollHeight || 0, listEl?.scrollHeight || 0, menuRect.height || 0)

        const nextPos = computePortalMenuPosition({
            triggerRect,
            menuWidth: menuRect.width || menuEl.offsetWidth || 200,
            menuScrollHeight: naturalScrollHeight,
            viewportWidth,
            viewportHeight,
            align,
            boundsRect
        })
        setPortalPosition(prev => (
            prev.top === nextPos.top
            && prev.left === nextPos.left
            && prev.maxHeight === nextPos.maxHeight
            && prev.placement === nextPos.placement
            && prev.maxWidth === nextPos.maxWidth
                ? prev
                : nextPos
        ))
    }, [align, canUsePortal, triggerRef])

    useIsomorphicLayoutEffect(() => {
        if (!open || !canUsePortal) {
            return undefined
        }
        const handleUpdate = () => {
            updatePosition()
            syncScrollState()
        }
        handleUpdate()
        window.addEventListener('resize', handleUpdate)
        window.addEventListener('scroll', handleUpdate, true)
        let resizeObserver: ResizeObserver | undefined
        if (typeof ResizeObserver !== 'undefined') {
            resizeObserver = new ResizeObserver(handleUpdate)
            if (menuRef.current) {
                resizeObserver.observe(menuRef.current)
            }
            if (listRef.current) {
                resizeObserver.observe(listRef.current)
            }
            if (triggerRef.current) {
                resizeObserver.observe(triggerRef.current)
                const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 1024
                const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 768
                const { containers } = getEnclosingBoundsRect(
                    triggerRef.current,
                    triggerRef.current.getBoundingClientRect(),
                    viewportWidth,
                    viewportHeight,
                    PORTAL_MENU_EDGE_MARGIN
                )
                containers.forEach(el => resizeObserver?.observe(el))
            }
        }
        return () => {
            window.removeEventListener('resize', handleUpdate)
            window.removeEventListener('scroll', handleUpdate, true)
            resizeObserver?.disconnect()
        }
    }, [open, canUsePortal, entries, triggerRef, updatePosition, syncScrollState])

    useIsomorphicLayoutEffect(() => {
        if (!open) {
            stopHoldScroll()
            setScrollState(prev => (
                !prev.hasOverflow && !prev.canScrollUp && !prev.canScrollDown
                    ? prev
                    : { hasOverflow: false, canScrollUp: false, canScrollDown: false }
            ))
            return
        }
        syncScrollState()
    }, [open, entries, portalPosition.maxHeight, portalPosition.maxWidth, syncScrollState, stopHoldScroll])

    React.useEffect(() => {
        if (!open || typeof document === 'undefined') {
            return undefined
        }

        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target
            if (!target) {
                return
            }
            const isNodeCheckable = typeof Node === 'undefined' || target instanceof Node
            if (!isNodeCheckable) {
                return
            }
            const targetNode = target as Node
            if (
                containerRef.current?.contains(targetNode)
                || menuRef.current?.contains(targetNode)
            ) {
                return
            }
            onClose(false)
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault()
                onClose(true)
                return
            }
            if (event.key === 'Tab') {
                onClose(false)
                return
            }
            if (
                event.key !== 'ArrowDown'
                && event.key !== 'ArrowUp'
                && event.key !== 'Home'
                && event.key !== 'End'
            ) {
                return
            }

            const eventTarget = event.target as { tagName?: string } | null
            const tag = eventTarget?.tagName?.toUpperCase()
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
                return
            }

            const menuEl = menuRef.current
            if (!menuEl) {
                return
            }

            const focusableItems = Array.from(
                menuEl.querySelectorAll<HTMLElement>(
                    '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]'
                )
            ).filter(item => !item.hasAttribute('disabled') && item.getAttribute('aria-disabled') !== 'true')

            if (focusableItems.length === 0) {
                return
            }

            event.preventDefault()
            const activeEl = document.activeElement as HTMLElement | null
            const currentIdx = activeEl ? focusableItems.indexOf(activeEl) : -1
            let targetIdx = 0

            if (event.key === 'ArrowDown') {
                targetIdx = currentIdx === -1 ? 0 : (currentIdx + 1) % focusableItems.length
            } else if (event.key === 'ArrowUp') {
                targetIdx = currentIdx <= 0 ? focusableItems.length - 1 : currentIdx - 1
            } else if (event.key === 'Home') {
                targetIdx = 0
            } else if (event.key === 'End') {
                targetIdx = focusableItems.length - 1
            }

            const targetEl = focusableItems[targetIdx]
            if (targetEl) {
                targetEl.focus()
                if (typeof targetEl.scrollIntoView === 'function') {
                    targetEl.scrollIntoView({ block: 'nearest' })
                }
                syncScrollState()
            }
        }

        document.addEventListener('pointerdown', handlePointerDown)
        document.addEventListener('keydown', handleKeyDown)
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown)
            document.removeEventListener('keydown', handleKeyDown)
        }
    }, [open, containerRef, onClose, syncScrollState])

    if (!open) {
        return null
    }

    const menuClasses = [
        'app-toolbar-menu',
        canUsePortal ? 'is-portal' : '',
        align === 'right' ? 'align-right' : 'align-left',
        scrollState.hasOverflow ? 'has-vertical-overflow' : ''
    ].filter(Boolean).join(' ')

    const portalStyle: React.CSSProperties | undefined = canUsePortal
        ? {
            top: portalPosition.top,
            left: portalPosition.left,
            maxHeight: portalPosition.maxHeight,
            ...(portalPosition.maxWidth !== undefined
                ? {
                    maxWidth: portalPosition.maxWidth < 288
                        ? portalPosition.maxWidth
                        : `min(18rem, ${portalPosition.maxWidth}px)`,
                    ...(portalPosition.maxWidth < 192 ? { minWidth: portalPosition.maxWidth } : {})
                }
                : {})
        }
        : undefined

    const menuNode = (
        <div
            ref={menuRef}
            className={menuClasses}
            role='menu'
            aria-label={menuLabel}
            style={portalStyle}
        >
            {scrollState.hasOverflow && (
                <button
                    ref={upButtonRef}
                    type='button'
                    tabIndex={-1}
                    className='app-toolbar-menu-scroll-btn app-toolbar-menu-scroll-up'
                    aria-label='Scroll menu up'
                    disabled={!scrollState.canScrollUp}
                    onPointerDown={event => {
                        event.preventDefault()
                        startHoldScroll(-1)
                    }}
                    onPointerUp={stopHoldScroll}
                    onPointerLeave={stopHoldScroll}
                    onPointerCancel={stopHoldScroll}
                    onClick={() => {
                        if (!holdTriggeredRef.current) {
                            scrollMenuBy(-1)
                        }
                        holdTriggeredRef.current = false
                    }}
                >
                    <ChevronUpIcon size={14}/>
                </button>
            )}
            <div
                ref={listRef}
                className='app-toolbar-menu-items'
                onScroll={syncScrollState}
            >
            {entries.map(entry => {
                if (entry.kind === 'separator') {
                    return <div key={entry.key} className='app-toolbar-menu-separator' role='separator'/>
                }
                if (entry.kind === 'heading') {
                    return (
                        <div key={entry.key} className='app-toolbar-menu-heading' role='presentation'>
                            {entry.label}
                        </div>
                    )
                }
                if (entry.kind === 'info') {
                    return (
                        <div
                            key={entry.key}
                            className='app-toolbar-menu-info'
                            role='presentation'
                            title={entry.title}
                        >
                            {entry.label}
                        </div>
                    )
                }
                if (entry.kind === 'control') {
                    const resolvedAria = entry.ariaLabel
                        || (typeof entry.label === 'string' ? entry.label : undefined)
                    return (
                        <div key={entry.key} className='app-toolbar-menu-control' role='presentation'>
                            {hasRenderableNode(entry.label) && (
                                <span className='app-toolbar-menu-control-label'>{entry.label}</span>
                            )}
                            <input
                                type='range'
                                min={entry.min}
                                max={entry.max}
                                step={entry.step}
                                value={entry.value}
                                aria-label={resolvedAria}
                                disabled={entry.disabled}
                                onChange={event => entry.onValueChange?.(Number(event.currentTarget.value))}
                            />
                        </div>
                    )
                }
                if (entry.kind === 'radio' || entry.kind === 'checkbox') {
                    const roleAttr = entry.kind === 'radio' ? 'menuitemradio' : 'menuitemcheckbox'
                    const checkClasses = [
                        'app-toolbar-menu-item',
                        entry.checked ? 'is-active' : ''
                    ].filter(Boolean).join(' ')
                    return (
                        <button
                            key={entry.key}
                            type='button'
                            role={roleAttr}
                            aria-checked={entry.checked}
                            disabled={entry.disabled}
                            title={entry.title}
                            className={checkClasses}
                            onClick={() => {
                                if (!entry.disabled) {
                                    entry.onSelect?.()
                                    onClose(false)
                                }
                            }}
                        >
                            <span className='app-toolbar-menu-item-check' aria-hidden='true'>
                                {entry.checked ? <CheckIcon size={14}/> : null}
                            </span>
                            {entry.icon}
                            <span className='app-toolbar-menu-item-label'>{entry.label}</span>
                        </button>
                    )
                }

                if (entry.kind !== 'action') {
                    return null
                }

                const itemClasses = [
                    'app-toolbar-menu-item',
                    entry.active ? 'is-active' : '',
                    entry.tone === 'danger' ? 'is-danger' : ''
                ].filter(Boolean).join(' ')

                const itemContent = (
                    <>
                        {entry.icon}
                        <span className='app-toolbar-menu-item-label'>{entry.label}</span>
                    </>
                )

                if (entry.to && !entry.disabled) {
                    return (
                        <NavLink
                            key={entry.key}
                            to={entry.to}
                            role='menuitem'
                            title={entry.title}
                            className={itemClasses}
                            onClick={() => {
                                entry.onSelect?.()
                                onClose(false)
                            }}
                        >
                            {itemContent}
                        </NavLink>
                    )
                }

                if (entry.href && !entry.disabled) {
                    return (
                        <a
                            key={entry.key}
                            href={entry.href}
                            download={entry.download}
                            target={entry.target}
                            rel={entry.rel}
                            role='menuitem'
                            title={entry.title}
                            className={itemClasses}
                            onClick={event => {
                                if (entry.onSelect) {
                                    event.preventDefault()
                                    entry.onSelect()
                                }
                                onClose(false)
                            }}
                        >
                            {itemContent}
                        </a>
                    )
                }

                return (
                    <button
                        key={entry.key}
                        type='button'
                        role='menuitem'
                        disabled={entry.disabled}
                        title={entry.title}
                        className={itemClasses}
                        onClick={() => {
                            if (!entry.disabled) {
                                entry.onSelect?.()
                                onClose(false)
                            }
                        }}
                    >
                        {itemContent}
                    </button>
                )
            })}
            </div>
            {scrollState.hasOverflow && (
                <button
                    ref={downButtonRef}
                    type='button'
                    tabIndex={-1}
                    className='app-toolbar-menu-scroll-btn app-toolbar-menu-scroll-down'
                    aria-label='Scroll menu down'
                    disabled={!scrollState.canScrollDown}
                    onPointerDown={event => {
                        event.preventDefault()
                        startHoldScroll(1)
                    }}
                    onPointerUp={stopHoldScroll}
                    onPointerLeave={stopHoldScroll}
                    onPointerCancel={stopHoldScroll}
                    onClick={() => {
                        if (!holdTriggeredRef.current) {
                            scrollMenuBy(1)
                        }
                        holdTriggeredRef.current = false
                    }}
                >
                    <ChevronDownIcon size={14}/>
                </button>
            )}
        </div>
    )

    if (canUsePortal) {
        return ReactDOM.createPortal(menuNode, document.body)
    }
    return menuNode
}

export const ToolbarDropdown: React.FC<ToolbarDropdownProps> = ({
    label,
    icon,
    ariaLabel,
    title,
    menuLabel,
    variant = 'default',
    align = 'left',
    disabled = false,
    defaultOpen = false,
    className,
    items
}) => {
    const [open, setOpen] = React.useState(defaultOpen)
    const containerRef = React.useRef<HTMLDivElement>(null)
    const triggerRef = React.useRef<HTMLButtonElement>(null)

    const hasActionableItems = items.some(item => item.kind !== 'separator')
    const isTriggerDisabled = disabled || !hasActionableItems

    React.useEffect(() => {
        if (isTriggerDisabled && open) {
            setOpen(false)
        }
    }, [isTriggerDisabled, open])

    const handleClose = React.useCallback((restoreFocus = false) => {
        setOpen(false)
        if (restoreFocus) {
            triggerRef.current?.focus()
        }
    }, [])

    const resolvedMenuLabel = menuLabel || ariaLabel || (typeof label === 'string' ? `${label} menu` : 'Actions menu')
    const normalizedEntries = React.useMemo<ToolbarOverflowMenuEntry[]>(
        () => items.map(item => (
            item.kind === 'separator'
                ? { kind: 'separator', key: item.key }
                : { ...item, kind: 'action' }
        )),
        [items]
    )

    return (
        <div
            ref={containerRef}
            className={['app-toolbar-dropdown', className || ''].filter(Boolean).join(' ')}
        >
            <button
                ref={triggerRef}
                type='button'
                disabled={isTriggerDisabled}
                className={[
                    'app-toolbar-btn',
                    'app-toolbar-dropdown-trigger',
                    variant !== 'default' ? variant : '',
                    open ? 'is-open' : ''
                ].filter(Boolean).join(' ')}
                aria-haspopup='menu'
                aria-expanded={open}
                aria-label={ariaLabel}
                title={title}
                onClick={() => setOpen(prev => !prev)}
            >
                {icon}
                <span className='app-toolbar-btn-label'>{label}</span>
                <ChevronDownIcon size={14} className='app-toolbar-caret'/>
            </button>

            <ToolbarMenuPopup
                open={open}
                entries={normalizedEntries}
                menuLabel={resolvedMenuLabel}
                align={align}
                containerRef={containerRef}
                triggerRef={triggerRef}
                onClose={handleClose}
            />
        </div>
    )
}

function collectToolbarDomItems(toolbarEl: HTMLElement): HTMLElement[] {
    const items: HTMLElement[] = []
    for (const child of Array.from(toolbarEl.children)) {
        const el = child as HTMLElement
        if (el.classList.contains('app-toolbar-more-dropdown')) {
            continue
        }
        if (el.classList.contains('app-toolbar-group')) {
            for (const groupChild of Array.from(el.children)) {
                items.push(groupChild as HTMLElement)
            }
        } else {
            items.push(el)
        }
    }
    return items
}

function getDomElementOverflowPriority(domEl: HTMLElement): number {
    if (
        domEl.matches(
            '.editor-autosave-pill, .editor-grid-readout, .editor-placement-pill, .editor-selection-badge, .uvr-selection-tier, .badge, [role="status"]'
        )
    ) {
        return -1
    }
    if (
        domEl.classList.contains('editor-save-btn')
        || domEl.classList.contains('editor-swatch-trigger')
        || domEl.querySelector('.editor-swatch-trigger, .editor-save-btn') !== null
        || domEl.getAttribute('aria-label') === 'Clear selection'
        || domEl.matches('button.button.fill.green.editor-icon-btn')
    ) {
        return 1
    }
    return 0
}

function areNumberArraysEqual(a: number[], b: number[]): boolean {
    if (a.length !== b.length) {
        return false
    }
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) {
            return false
        }
    }
    return true
}

interface ToolbarOverflowState {
    hiddenIndices: number[]
    collapsedSpacerIndices: number[]
    showMoreTrigger: boolean
}

const EMPTY_OVERFLOW_STATE: ToolbarOverflowState = {
    hiddenIndices: [],
    collapsedSpacerIndices: [],
    showMoreTrigger: false
}

export const Toolbar: React.FC<ToolbarProps> = ({
    label,
    className,
    compact = false,
    embedded = false,
    children
}) => {
    const toolbarRef = React.useRef<HTMLDivElement>(null)
    const moreContainerRef = React.useRef<HTMLDivElement>(null)
    const moreTriggerRef = React.useRef<HTMLButtonElement>(null)
    const registeredControlsRef = React.useRef<Map<string, ToolbarRegisteredControlEntry>>(new Map())
    const isApplyingRef = React.useRef(false)
    const observerRef = React.useRef<MutationObserver | null>(null)

    const [overflowState, setOverflowState] = React.useState<ToolbarOverflowState>(EMPTY_OVERFLOW_STATE)
    const [moreOpen, setMoreOpen] = React.useState(false)

    const overflowContextValue = React.useMemo<ToolbarOverflowContextValue>(() => ({
        registerControl: (id, entry) => {
            registeredControlsRef.current.set(id, entry)
        },
        unregisterControl: id => {
            registeredControlsRef.current.delete(id)
        }
    }), [])

    const applyHiddenDomClasses = React.useCallback((
        toolbarEl: HTMLElement,
        hiddenIndices: number[],
        collapsedSpacerIndices: number[]
    ) => {
        const hiddenSet = new Set<number>([...hiddenIndices, ...collapsedSpacerIndices])
        isApplyingRef.current = true
        try {
            const domItems = collectToolbarDomItems(toolbarEl)
            domItems.forEach((domEl, idx) => {
                const shouldHide = hiddenSet.has(idx)
                if (domEl.classList.contains('is-toolbar-overflow-hidden') !== shouldHide) {
                    domEl.classList.toggle('is-toolbar-overflow-hidden', shouldHide)
                }
            })

            const groups = Array.from(toolbarEl.children).filter(
                child => (child as HTMLElement).classList.contains('app-toolbar-group')
            ) as HTMLElement[]

            for (const group of groups) {
                const groupChildren = Array.from(group.children) as HTMLElement[]
                const isGroupEmpty = groupChildren.length > 0 && groupChildren.every(
                    child => child.classList.contains('is-toolbar-overflow-hidden')
                        || window.getComputedStyle(child).display === 'none'
                )
                if (group.classList.contains('is-toolbar-overflow-hidden') !== isGroupEmpty) {
                    group.classList.toggle('is-toolbar-overflow-hidden', isGroupEmpty)
                }
            }
            observerRef.current?.takeRecords()
        } finally {
            isApplyingRef.current = false
        }
    }, [])

    const measureOverflow = React.useCallback(() => {
        const toolbarEl = toolbarRef.current
        if (!toolbarEl || typeof window === 'undefined') {
            return
        }

        const moreContainerEl = moreContainerRef.current
        const prevMoreDisplay = moreContainerEl ? moreContainerEl.style.display : ''
        let measuredMoreWidth = DEFAULT_MORE_TRIGGER_WIDTH

        isApplyingRef.current = true
        let nextState: ToolbarOverflowState = EMPTY_OVERFLOW_STATE
        try {
            if (moreContainerEl && moreTriggerRef.current) {
                const triggerRect = moreTriggerRef.current.getBoundingClientRect()
                measuredMoreWidth = Math.max(
                    triggerRect.width || moreTriggerRef.current.offsetWidth || DEFAULT_MORE_TRIGGER_WIDTH,
                    32
                )
            }

            const domItems = collectToolbarDomItems(toolbarEl)
            for (const domEl of domItems) {
                domEl.classList.remove('is-toolbar-overflow-hidden')
            }
            for (const child of Array.from(toolbarEl.children)) {
                const el = child as HTMLElement
                if (el.classList.contains('app-toolbar-group')) {
                    el.classList.remove('is-toolbar-overflow-hidden')
                }
            }
            if (moreContainerEl) {
                moreContainerEl.style.display = 'none'
            }

            const toolbarStyle = window.getComputedStyle(toolbarEl)
            if (toolbarStyle.display === 'none' || toolbarEl.clientWidth <= 0) {
                nextState = EMPTY_OVERFLOW_STATE
            } else {
                const padLeft = parseFloat(toolbarStyle.paddingLeft || '0') || 0
                const padRight = parseFloat(toolbarStyle.paddingRight || '0') || 0
                let containerWidth = toolbarEl.clientWidth - padLeft - padRight

                const headerCenter = toolbarEl.closest('.app-header-center') as HTMLElement | null
                if (headerCenter) {
                    const headerRow = headerCenter.closest('.app-header-row') as HTMLElement | null
                    if (headerRow) {
                        const rowStyle = window.getComputedStyle(headerRow)
                        const gridColumns = (rowStyle.gridTemplateColumns || '')
                            .trim()
                            .split(/\s+/)
                            .filter(Boolean)
                        if (gridColumns.length >= 3) {
                            const rowPadLeft = parseFloat(rowStyle.paddingLeft || '0') || 0
                            const rowPadRight = parseFloat(rowStyle.paddingRight || '0') || 0
                            const rowInnerWidth = headerRow.clientWidth - rowPadLeft - rowPadRight
                            const rowGap = parseFloat(rowStyle.columnGap || rowStyle.gap || '0') || 0
                            const leftEl = headerRow.querySelector('.app-header-left') as HTMLElement | null
                            const rightEl = headerRow.querySelector('.app-header-right') as HTMLElement | null
                            const leftScrollWidth = leftEl ? leftEl.scrollWidth : 0
                            const rightScrollWidth = rightEl ? rightEl.scrollWidth : 0
                            const centerBudget = rowInnerWidth - 2 * rowGap - 2 * Math.max(
                                rightScrollWidth,
                                Math.min(leftScrollWidth, Math.max(rightScrollWidth, 120))
                            )
                            containerWidth = Math.min(containerWidth, centerBudget)
                        }
                    }
                }

                if (containerWidth <= 0) {
                    nextState = EMPTY_OVERFLOW_STATE
                } else {
                    const gapPx = parseFloat(toolbarStyle.columnGap || toolbarStyle.gap || '0') || 0
                    const layoutItems: ToolbarOverflowLayoutItem[] = []

                    domItems.forEach((domEl, idx) => {
                        const computed = window.getComputedStyle(domEl)
                        if (computed.display === 'none') {
                            return
                        }
                        if (domEl.classList.contains('app-toolbar-spacer')) {
                            layoutItems.push({ index: idx, kind: 'spacer', width: 0, priority: 0 })
                            return
                        }
                        if (domEl.classList.contains('app-toolbar-separator')) {
                            const rect = domEl.getBoundingClientRect()
                            layoutItems.push({
                                index: idx,
                                kind: 'separator',
                                width: rect.width || domEl.offsetWidth || 1,
                                priority: 0
                            })
                            return
                        }
                        const rect = domEl.getBoundingClientRect()
                        layoutItems.push({
                            index: idx,
                            kind: 'item',
                            width: rect.width || domEl.offsetWidth || 0,
                            priority: getDomElementOverflowPriority(domEl)
                        })
                    })

                    nextState = computeToolbarOverflowIndices(
                        containerWidth,
                        layoutItems,
                        gapPx,
                        measuredMoreWidth
                    )
                }
            }
        } finally {
            if (moreContainerEl) {
                moreContainerEl.style.display = prevMoreDisplay
            }
            isApplyingRef.current = false
        }

        applyHiddenDomClasses(toolbarEl, nextState.hiddenIndices, nextState.collapsedSpacerIndices)

        setOverflowState(prev => (
            prev.showMoreTrigger === nextState.showMoreTrigger
            && areNumberArraysEqual(prev.hiddenIndices, nextState.hiddenIndices)
            && areNumberArraysEqual(prev.collapsedSpacerIndices, nextState.collapsedSpacerIndices)
                ? prev
                : nextState
        ))
    }, [applyHiddenDomClasses])

    useIsomorphicLayoutEffect(() => {
        measureOverflow()
    }, [children, measureOverflow])

    useIsomorphicLayoutEffect(() => {
        const toolbarEl = toolbarRef.current
        if (!toolbarEl) {
            return
        }
        applyHiddenDomClasses(toolbarEl, overflowState.hiddenIndices, overflowState.collapsedSpacerIndices)
    }, [overflowState, applyHiddenDomClasses])

    React.useEffect(() => {
        if (!overflowState.showMoreTrigger && moreOpen) {
            setMoreOpen(false)
        }
    }, [overflowState.showMoreTrigger, moreOpen])

    React.useEffect(() => {
        const toolbarEl = toolbarRef.current
        if (!toolbarEl || typeof window === 'undefined') {
            return undefined
        }

        let rafId: number | null = null
        const scheduleMeasure = () => {
            if (rafId !== null) {
                return
            }
            rafId = window.requestAnimationFrame(() => {
                rafId = null
                measureOverflow()
            })
        }

        window.addEventListener('resize', scheduleMeasure)

        let resizeObserver: ResizeObserver | null = null
        if (typeof ResizeObserver !== 'undefined') {
            resizeObserver = new ResizeObserver(() => {
                scheduleMeasure()
            })
            if (toolbarEl.parentElement) {
                resizeObserver.observe(toolbarEl.parentElement)
            }
            const headerRow = toolbarEl.closest('.app-header-row')
            if (headerRow && headerRow !== toolbarEl.parentElement) {
                resizeObserver.observe(headerRow)
            }
        }

        return () => {
            window.removeEventListener('resize', scheduleMeasure)
            resizeObserver?.disconnect()
            if (rafId !== null) {
                window.cancelAnimationFrame(rafId)
            }
        }
    }, [measureOverflow])

    React.useEffect(() => {
        const toolbarEl = toolbarRef.current
        if (
            !toolbarEl
            || typeof MutationObserver === 'undefined'
            || (!overflowState.showMoreTrigger && overflowState.collapsedSpacerIndices.length === 0)
        ) {
            observerRef.current = null
            return undefined
        }

        const observer = new MutationObserver(mutations => {
            if (isApplyingRef.current) {
                return
            }
            const hasChildListChange = mutations.some(
                mutation => mutation.type === 'childList'
                    && !(mutation.target instanceof Element && mutation.target.closest('.app-toolbar-more-dropdown'))
            )
            if (hasChildListChange) {
                measureOverflow()
                return
            }

            const hiddenSet = new Set([
                ...overflowState.hiddenIndices,
                ...overflowState.collapsedSpacerIndices
            ])
            const domItems = collectToolbarDomItems(toolbarEl)
            const needsReapply = domItems.some(
                (domEl, idx) => domEl.classList.contains('is-toolbar-overflow-hidden') !== hiddenSet.has(idx)
            )
            if (needsReapply) {
                applyHiddenDomClasses(toolbarEl, overflowState.hiddenIndices, overflowState.collapsedSpacerIndices)
            }
        })

        observerRef.current = observer
        observer.observe(toolbarEl, {
            attributes: true,
            attributeFilter: ['class'],
            childList: true,
            subtree: true
        })

        return () => {
            observer.disconnect()
            if (observerRef.current === observer) {
                observerRef.current = null
            }
        }
    }, [overflowState, applyHiddenDomClasses, measureOverflow])

    const handleCloseMore = React.useCallback((restoreFocus = false) => {
        setMoreOpen(false)
        if (restoreFocus) {
            moreTriggerRef.current?.focus()
        }
    }, [])

    const overflowMenuEntries = React.useMemo<ToolbarOverflowMenuEntry[]>(() => {
        if (!moreOpen || overflowState.hiddenIndices.length === 0) {
            return []
        }
        const flatNodes = flattenToolbarReactChildren(children)
        const domItems = toolbarRef.current ? collectToolbarDomItems(toolbarRef.current) : []
        const canPairNodes = flatNodes.length === domItems.length

        const hiddenElements: React.ReactNode[] = []
        const hiddenDomElements: (HTMLElement | null | undefined)[] = []

        for (const idx of overflowState.hiddenIndices) {
            hiddenElements.push(canPairNodes ? flatNodes[idx] : undefined)
            hiddenDomElements.push(domItems[idx])
        }

        return extractOverflowMenuEntries({
            elements: hiddenElements,
            domElements: hiddenDomElements,
            registeredControls: Array.from(registeredControlsRef.current.values())
        })
    }, [moreOpen, overflowState.hiddenIndices, children])

    const hasCollapsedSpacer = overflowState.collapsedSpacerIndices.length > 0

    return (
        <ToolbarOverflowContext.Provider value={overflowContextValue}>
            <div
                ref={toolbarRef}
                className={[
                    'app-toolbar',
                    compact ? 'is-compact' : '',
                    embedded ? 'is-embedded' : '',
                    className || ''
                ].filter(Boolean).join(' ')}
                role={embedded ? undefined : 'toolbar'}
                aria-label={embedded ? undefined : label}
            >
                {children}

                {overflowState.showMoreTrigger && (
                    <div
                        ref={moreContainerRef}
                        className={[
                            'app-toolbar-dropdown',
                            'app-toolbar-more-dropdown',
                            hasCollapsedSpacer ? 'has-spacer' : ''
                        ].filter(Boolean).join(' ')}
                    >
                        <button
                            ref={moreTriggerRef}
                            type='button'
                            className={[
                                'app-toolbar-btn',
                                'app-toolbar-more-trigger',
                                moreOpen ? 'is-open' : ''
                            ].filter(Boolean).join(' ')}
                            aria-haspopup='menu'
                            aria-expanded={moreOpen}
                            aria-label='More actions'
                            title='More actions'
                            onClick={() => setMoreOpen(prev => !prev)}
                        >
                            <MoreHorizontalIcon size={16}/>
                        </button>

                        <ToolbarMenuPopup
                            open={moreOpen}
                            entries={overflowMenuEntries}
                            menuLabel={label ? `${label} overflow menu` : 'More actions menu'}
                            align='right'
                            containerRef={moreContainerRef}
                            triggerRef={moreTriggerRef}
                            onClose={handleCloseMore}
                        />
                    </div>
                )}
            </div>
        </ToolbarOverflowContext.Provider>
    )
}
