import * as React from 'react'

import { getPlainPartLabel } from '../../functions/plainLabels'
import {
    CloseIcon,
    GridDownIcon,
    GridUpIcon,
    HistoryIcon,
    JumpDownIcon,
    JumpUpIcon,
    PartIcon,
    PlacementIcon,
    RedoIcon,
    ResetCameraIcon,
    SaveIcon,
    UndoIcon
} from '../icons/EditorIcons'
import {
    Toolbar,
    ToolbarButton,
    ToolbarGroup,
    ToolbarSeparator,
    ToolbarSpacer
} from '../toolbar/Toolbar'

export type EditorAutoSaveStatus = 'idle' | 'saving' | 'saved' | 'restored'

export interface EditorToolbarProps {
    canUndo: boolean
    canRedo: boolean
    canSave?: boolean
    pendingCount: number
    autoSaveStatus?: EditorAutoSaveStatus
    onSave: () => void
    onUndo: () => void
    onRedo: () => void
    extraActions?: React.ReactNode
    embedded?: boolean
    className?: string
}

export const EditorToolbar: React.FC<EditorToolbarProps> = ({
    canUndo,
    canRedo,
    canSave = true,
    pendingCount,
    autoSaveStatus = 'idle',
    onSave,
    onUndo,
    onRedo,
    extraActions,
    embedded = false,
    className
}) => (
    <Toolbar
        label='Model editor toolbar'
        embedded={embedded}
        className={['editor-top-toolbar', className || ''].filter(Boolean).join(' ')}
    >
        <ToolbarGroup label='Save and auto-save status'>
            <ToolbarButton
                label='Save Snapshot'
                icon={<SaveIcon/>}
                variant='success'
                className='editor-save-btn'
                title={canSave ? 'Save build snapshot' : 'Sign in with edit permission to save'}
                ariaLabel='Save Snapshot'
                disabled={!canSave}
                onClick={onSave}
            >
                {pendingCount > 0 && (
                    <span className='editor-count-badge' title={`${pendingCount} unsaved change(s)`}>
                        {pendingCount}
                    </span>
                )}
            </ToolbarButton>
            {autoSaveStatus !== 'idle' && (
                <span className={`editor-autosave-pill status-${autoSaveStatus}`} role='status'>
                    {autoSaveStatus === 'saving'
                        ? 'Saving…'
                        : autoSaveStatus === 'restored'
                            ? '✓ Draft restored'
                            : '✓ Auto-saved'}
                </span>
            )}
        </ToolbarGroup>

        <ToolbarSeparator/>

        <ToolbarGroup label='Undo and redo'>
            <ToolbarButton
                icon={<UndoIcon/>}
                title='Undo last operation (Ctrl+Z)'
                ariaLabel='Undo'
                disabled={!canUndo}
                onClick={onUndo}
            />
            <ToolbarButton
                icon={<RedoIcon/>}
                title='Redo next operation (Ctrl+Y)'
                ariaLabel='Redo'
                disabled={!canRedo}
                onClick={onRedo}
            />
        </ToolbarGroup>

        {extraActions && (
            <>
                <ToolbarSpacer/>
                <ToolbarGroup label='Editor modes and tools' className='editor-extra-actions'>
                    {extraActions}
                </ToolbarGroup>
            </>
        )}
    </Toolbar>
)

export interface EditorBottomToolbarProps {
    isHistoryOpen: boolean
    isPaletteOpen: boolean
    visibleOpsCount: number
    displayLevel: number
    activePlacementBlock?: string
    onToggleHistory: () => void
    onTogglePalette: () => void
    onGridUp: () => void
    onGridDown: () => void
    onJumpGridUp: () => void
    onJumpGridDown: () => void
    onResetCamera: () => void
    onCancelPlacement: () => void
    embedded?: boolean
    className?: string
}

export const EditorBottomToolbar: React.FC<EditorBottomToolbarProps> = ({
    isHistoryOpen,
    isPaletteOpen,
    visibleOpsCount,
    displayLevel,
    activePlacementBlock,
    onToggleHistory,
    onTogglePalette,
    onGridUp,
    onGridDown,
    onJumpGridUp,
    onJumpGridDown,
    onResetCamera,
    onCancelPlacement,
    embedded = false,
    className
}) => (
    <Toolbar
        label='Model editor bottom toolbar'
        embedded={embedded}
        className={['editor-bottom-toolbar', className || ''].filter(Boolean).join(' ')}
    >
        <ToolbarGroup label='Steps drawer'>
            <ToolbarButton
                label='Steps'
                icon={<HistoryIcon/>}
                active={isHistoryOpen}
                activeTone='compare'
                expanded={isHistoryOpen}
                title='Toggle Steps & Model Parts drawer'
                ariaLabel='Toggle Steps & Model Parts drawer'
                onClick={onToggleHistory}
            >
                {visibleOpsCount > 0 && (
                    <span className='editor-tab-badge'>{visibleOpsCount}</span>
                )}
            </ToolbarButton>
        </ToolbarGroup>

        <ToolbarSpacer/>

        <ToolbarGroup label='Grid and camera controls' className='editor-grid-group'>
            <span className='editor-grid-readout' title={`Insertion grid level: ${displayLevel}`}>
                <span className='editor-grid-label'>Level</span>
                <strong>{displayLevel}</strong>
            </span>
            <ToolbarButton
                icon={<GridUpIcon/>}
                title='Move insertion grid upwards'
                ariaLabel='Move insertion grid upwards'
                onClick={onGridUp}
            />
            <ToolbarButton
                icon={<GridDownIcon/>}
                title='Move insertion grid downwards'
                ariaLabel='Move insertion grid downwards'
                onClick={onGridDown}
            />
            <ToolbarButton
                icon={<JumpUpIcon/>}
                title='Snap grid to highest part'
                ariaLabel='Snap grid to highest part'
                onClick={onJumpGridUp}
            />
            <ToolbarButton
                icon={<JumpDownIcon/>}
                title='Snap grid to lowest part'
                ariaLabel='Snap grid to lowest part'
                onClick={onJumpGridDown}
            />
            <ToolbarSeparator/>
            <ToolbarButton
                icon={<ResetCameraIcon/>}
                title='Fit model to view'
                ariaLabel='Reset camera'
                onClick={onResetCamera}
            />
            {activePlacementBlock && (
                <div className='editor-placement-pill'>
                    <PlacementIcon/>
                    <span>Place {getPlainPartLabel(activePlacementBlock)}</span>
                    <button
                        type='button'
                        className='editor-pill-close'
                        title='Cancel placement mode (Esc)'
                        aria-label='Cancel placement mode'
                        onClick={onCancelPlacement}
                    >
                        <CloseIcon/>
                    </button>
                </div>
            )}
        </ToolbarGroup>

        <ToolbarSpacer/>

        <ToolbarGroup label='Bricks drawer'>
            <ToolbarButton
                label='Bricks'
                icon={<PartIcon/>}
                active={isPaletteOpen}
                activeTone='compare'
                expanded={isPaletteOpen}
                title='Toggle Bricks & Parts drawer'
                ariaLabel='Toggle Bricks & Parts drawer'
                onClick={onTogglePalette}
            />
        </ToolbarGroup>
    </Toolbar>
)
