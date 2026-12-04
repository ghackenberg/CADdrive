import * as React from 'react'

import { RedoIcon, SaveIcon, UndoIcon } from '../icons/EditorIcons'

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
    extraActions
}) => {
    return (
        <>
            <div className='editor-toolbar-group'>
                <button
                    type='button'
                    className='button fill green editor-icon-btn editor-save-btn'
                    title={canSave ? 'Save build snapshot' : 'Sign in with edit permission to save'}
                    aria-label='Save Snapshot'
                    disabled={!canSave}
                    onClick={onSave}
                >
                    <SaveIcon/>
                    <span className='editor-btn-label'>Save Snapshot</span>
                    {pendingCount > 0 && (
                        <span className='editor-count-badge' title={`${pendingCount} unsaved change(s)`}>
                            {pendingCount}
                        </span>
                    )}
                </button>
                {autoSaveStatus !== 'idle' && (
                    <span className={`editor-autosave-pill status-${autoSaveStatus}`} role='status'>
                        {autoSaveStatus === 'saving'
                            ? 'Saving…'
                            : autoSaveStatus === 'restored'
                                ? '✓ Draft restored'
                                : '✓ Auto-saved'}
                    </span>
                )}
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

            <div className='editor-toolbar-spacer'/>

            {extraActions && (
                <div className='editor-toolbar-group editor-extra-actions'>
                    {extraActions}
                </div>
            )}
        </>
    )
}
