import * as React from 'react'

import { FileClient } from 'productboard-client'
import { VersionRead } from 'productboard-common'

import { DownloadIcon, EditIcon, PartIcon, SettingsIcon, TreeIcon } from '../icons/EditorIcons'
import {
    Toolbar,
    ToolbarButton,
    ToolbarDropdown,
    ToolbarDropdownItem,
    ToolbarSelect,
    ToolbarSeparator,
    ToolbarSpacer
} from '../toolbar/Toolbar'

export function isWideModelGraphViewport(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return false
    }
    return window.matchMedia('(min-width: 100.0625em)').matches
}

export function formatVersionOptionLabel(
    version: Pick<VersionRead, 'major' | 'minor' | 'patch' | 'description'>
): string {
    const semver = `${version.major}.${version.minor}.${version.patch}`
    const description = (version.description || '').trim()
    return description ? `${semver}: ${description}` : semver
}

export function isLDrawEditableType(modelType?: VersionRead['modelType'] | string): boolean {
    const normalized = typeof modelType === 'string' ? modelType.toLowerCase() : ''
    return normalized === 'ldraw-model' || normalized === 'ldr' || normalized === 'mpd'
}

export async function downloadVersionFile(
    productId: string,
    version: Pick<VersionRead, 'versionId' | 'modelType'>,
    getFileUrl: (fileId: string, productIdHint?: string) => Promise<string> = FileClient.getFileUrl
): Promise<void> {
    const fileName = `${version.versionId}.${version.modelType}`
    const url = await getFileUrl(fileName, productId)
    if (typeof document === 'undefined' || !url) {
        return
    }
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = fileName
    anchor.rel = 'noopener noreferrer'
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
}

export interface LiveModelStageProps {
    toolbar?: React.ReactNode
    overlays?: React.ReactNode
    className?: string
    children?: React.ReactNode
}

export const LiveModelStage: React.FC<LiveModelStageProps> = ({
    toolbar,
    overlays,
    className,
    children
}) => (
    <div className={['widget', 'live_model_stage', className || ''].filter(Boolean).join(' ')}>
        {toolbar}
        <div className='live-model-stage-canvas'>
            {children}
            {overlays}
        </div>
    </div>
)

export interface LiveModelStageToolbarProps {
    productId: string
    versions?: VersionRead[]
    activeVersion?: VersionRead
    hideVersionSelect?: boolean
    hideGraph?: boolean
    graphOpen?: boolean
    toolbarLabel?: string
    actionsMenuOpen?: boolean
    contextActions?: ToolbarDropdownItem[]
    trailingControls?: React.ReactNode
    onSelectVersion?: (versionId: string) => void
    onToggleGraph?: () => void
    onOpenModelSettings?: () => void
    onDownloadModel?: () => void
}

export const LiveModelStageToolbar: React.FC<LiveModelStageToolbarProps> = ({
    productId,
    versions = [],
    activeVersion,
    hideVersionSelect = false,
    hideGraph = false,
    graphOpen = false,
    toolbarLabel,
    actionsMenuOpen = false,
    contextActions = [],
    trailingControls,
    onSelectVersion,
    onToggleGraph,
    onOpenModelSettings,
    onDownloadModel
}) => {
    const showVersionSelect = Boolean(!hideVersionSelect && activeVersion && versions.length > 0)

    const standardActions: ToolbarDropdownItem[] = []
    if (activeVersion && isLDrawEditableType(activeVersion.modelType)) {
        standardActions.push({
            key: 'open-in-editor',
            label: 'Open in Editor',
            icon: <EditIcon size={16}/>,
            to: `/products/${productId}/versions/${activeVersion.versionId}/editor`
        })
    }
    if (productId && productId !== 'new') {
        standardActions.push({
            key: 'browse-models',
            label: 'Browse Models',
            icon: <PartIcon size={16}/>,
            to: `/products/${productId}/versions`
        })
    }
    if (activeVersion) {
        standardActions.push(
            {
                key: 'model-settings',
                label: 'Model Settings',
                icon: <SettingsIcon size={16}/>,
                onSelect: onOpenModelSettings
            },
            {
                key: 'download-model',
                label: 'Download',
                icon: <DownloadIcon size={16}/>,
                onSelect: onDownloadModel
            }
        )
    }

    const actionItems: ToolbarDropdownItem[] = []
    if (contextActions.length > 0) {
        actionItems.push(...contextActions)
        if (standardActions.length > 0 && contextActions[contextActions.length - 1]?.kind !== 'separator') {
            actionItems.push({ kind: 'separator', key: 'context-actions-separator' })
        }
    }
    actionItems.push(...standardActions)

    return (
        <Toolbar label={toolbarLabel || '3D model toolbar'}>
            {showVersionSelect && activeVersion && (
                <>
                    <ToolbarSelect
                        value={activeVersion.versionId}
                        ariaLabel='Select 3D model version'
                        title='Select 3D model version'
                        onChange={event => onSelectVersion?.(event.currentTarget.value)}
                    >
                        {versions.map(version => (
                            <option key={version.versionId} value={version.versionId}>
                                {formatVersionOptionLabel(version)}
                            </option>
                        ))}
                    </ToolbarSelect>
                    <ToolbarSeparator/>
                </>
            )}

            {!hideGraph && (
                <ToolbarButton
                    label='Model Tree'
                    icon={<TreeIcon size={16}/>}
                    active={graphOpen}
                    pressed={graphOpen}
                    disabled={!activeVersion}
                    title={graphOpen ? 'Hide model tree' : 'Show model tree'}
                    onClick={onToggleGraph}
                />
            )}

            {trailingControls}

            <ToolbarSpacer/>

            <ToolbarDropdown
                label='Actions'
                align='right'
                defaultOpen={actionsMenuOpen}
                items={actionItems}
            />
        </Toolbar>
    )
}