import * as React from 'react'

import {
    AbortIcon,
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

export interface EditorToolbarProps {
    canUndo: boolean
    canRedo: boolean
    canSave?: boolean
    gridHeight: number
    pendingCount: number
    activePlacementBlock?: string
    isPaletteOpen: boolean
    isHistoryOpen: boolean
    onSave: () => void
    onAbort: () => void
    onUndo: () => void
    onRedo: () => void
    onGridStepUp: () => void
    onGridStepDown: () => void
    onJumpGridUp: () => void
    onJumpGridDown: () => void
    onResetCamera: () => void
    onTogglePalette: () => void
    onToggleHistory: () => void
    onCancelPlacement?: () => void
    extraActions?: React.ReactNode
}

export const EditorToolbar: React.FC<EditorToolbarProps> = ({
    canUndo,
    canRedo,
    canSave = true,
    gridHeight,
    pendingCount,
    activePlacementBlock,
    isPaletteOpen,
    isHistoryOpen,
    onSave,
    onAbort,
    onUndo,
    onRedo,
    onGridStepUp,
    onGridStepDown,
    onJumpGridUp,
    onJumpGridDown,
    onResetCamera,
    onTogglePalette,
    onToggleHistory,
    onCancelPlacement,
    extraActions
}) => {
    const displayLevel = Math.abs(gridHeight) < 1e-6 ? 0 : Math.round(gridHeight * 100) / 100

    return (
        <header className='editor-toolbar' role='toolbar' aria-label='Model editor toolbar'>
            <div className='editor-toolbar-group'>
                <button
                    type='button'
                    className='button fill green editor-icon-btn editor-save-btn'
                    title={canSave ? 'Save new version' : 'Sign in with edit permission to save'}
                    aria-label='Save new version'
                    disabled={!canSave}
                    onClick={onSave}
                >
                    <SaveIcon/>
                    <span className='editor-btn-label'>Save</span>
                    {pendingCount > 0 && (
                        <span className='editor-count-badge' title={`${pendingCount} unsaved edit(s)`}>
                            {pendingCount}
                        </span>
                    )}
                </button>
                <button
                    type='button'
                    className='button fill red editor-icon-btn'
                    title='Discard editing and go back'
                    aria-label='Discard editing and go back'
                    onClick={onAbort}
                >
                    <AbortIcon/>
                </button>
            </div>

            <div className='editor-toolbar-divider' aria-hidden='true'/>

            <div className='editor-toolbar-group'>
                <button
                    type='button'
                    className='button fill gray editor-icon-btn'
                    title='Undo last operation (Ctrl+Z)'
                    aria-label='Undo'
                    disabled={!canUndo}
                    onClick={onUndo}
                >
                    <UndoIcon/>
                </button>
                <button
                    type='button'
                    className='button fill gray editor-icon-btn'
                    title='Redo next operation (Ctrl+Y)'
                    aria-label='Redo'
                    disabled={!canRedo}
                    onClick={onRedo}
                >
                    <RedoIcon/>
                </button>
            </div>

            <div className='editor-toolbar-divider' aria-hidden='true'/>

            <div className='editor-toolbar-group editor-grid-group'>
                <span className='editor-grid-readout' title={`Insertion grid level: ${displayLevel}`}>
                    <span className='editor-grid-label'>Level</span>
                    <strong>{displayLevel}</strong>
                </span>
                <button
                    type='button'
                    className='button fill white editor-icon-btn'
                    title='Move insertion grid upwards'
                    aria-label='Move insertion grid upwards'
                    onClick={onGridStepUp}
                >
                    <GridUpIcon/>
                </button>
                <button
                    type='button'
                    className='button fill white editor-icon-btn'
                    title='Move insertion grid downwards'
                    aria-label='Move insertion grid downwards'
                    onClick={onGridStepDown}
                >
                    <GridDownIcon/>
                </button>
                <button
                    type='button'
                    className='button fill white editor-icon-btn'
                    title='Snap grid to highest part'
                    aria-label='Snap grid to highest part'
                    onClick={onJumpGridUp}
                >
                    <JumpUpIcon/>
                </button>
                <button
                    type='button'
                    className='button fill white editor-icon-btn'
                    title='Snap grid to lowest part'
                    aria-label='Snap grid to lowest part'
                    onClick={onJumpGridDown}
                >
                    <JumpDownIcon/>
                </button>
            </div>

            <div className='editor-toolbar-divider' aria-hidden='true'/>

            <div className='editor-toolbar-group'>
                <button
                    type='button'
                    className='button fill white editor-icon-btn'
                    title='Fit model to view'
                    aria-label='Reset camera'
                    onClick={onResetCamera}
                >
                    <ResetCameraIcon/>
                </button>
                {activePlacementBlock && (
                    <div className='editor-placement-pill'>
                        <PlacementIcon/>
                        <span>Place {activePlacementBlock}</span>
                        {onCancelPlacement && (
                            <button
                                type='button'
                                className='editor-pill-close'
                                title='Cancel placement mode (Esc)'
                                aria-label='Cancel placement mode'
                                onClick={onCancelPlacement}
                            >
                                <CloseIcon/>
                            </button>
                        )}
                    </div>
                )}
            </div>

            <div className='editor-toolbar-spacer'/>

            {extraActions && (
                <div className='editor-toolbar-group editor-extra-actions'>
                    {extraActions}
                </div>
            )}

            <div className='editor-toolbar-group editor-drawer-toggles'>
                <button
                    type='button'
                    className={`button ${isHistoryOpen ? 'fill blue' : 'fill white'} editor-icon-btn editor-drawer-toggle`}
                    title='Toggle History & Model Tree drawer'
                    aria-pressed={isHistoryOpen}
                    onClick={onToggleHistory}
                >
                    <HistoryIcon/>
                    <span className='editor-btn-label'>History</span>
                </button>
                <button
                    type='button'
                    className={`button ${isPaletteOpen ? 'fill blue' : 'fill white'} editor-icon-btn editor-drawer-toggle`}
                    title='Toggle Parts Palette drawer'
                    aria-pressed={isPaletteOpen}
                    onClick={onTogglePalette}
                >
                    <PartIcon/>
                    <span className='editor-btn-label'>Parts</span>
                </button>
            </div>
        </header>
    )
}
