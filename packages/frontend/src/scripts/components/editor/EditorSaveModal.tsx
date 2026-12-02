import * as React from 'react'

import { formatSemVer, SemVer, SemVerBump } from '../../hooks/useEditorOperations'
import { AbortIcon, ConflictIcon, SaveIcon } from '../icons/EditorIcons'

export interface EditorSaveModalProps {
    isOpen: boolean
    description: string
    bump: SemVerBump
    nextSemVer: SemVer
    baseVersionLabel?: string
    pendingOperationsCount: number
    isSaving: boolean
    errorMessage?: string
    onDescriptionChange: (value: string) => void
    onBumpChange: (bump: SemVerBump) => void
    onConfirmSave: () => void | Promise<void>
    onCancel: () => void
}

const BUMP_OPTIONS: { value: SemVerBump; label: string }[] = [
    { value: 'major', label: 'Major' },
    { value: 'minor', label: 'Minor' },
    { value: 'patch', label: 'Patch' }
]

export const EditorSaveModal: React.FC<EditorSaveModalProps> = ({
    isOpen,
    description,
    bump,
    nextSemVer,
    baseVersionLabel,
    pendingOperationsCount,
    isSaving,
    errorMessage,
    onDescriptionChange,
    onBumpChange,
    onConfirmSave,
    onCancel
}) => {
    const inputRef = React.useRef<HTMLInputElement>(null)

    React.useEffect(() => {
        if (isOpen) {
            inputRef.current?.focus()
        }
    }, [isOpen])

    React.useEffect(() => {
        if (!isOpen) {
            return undefined
        }
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !isSaving) {
                onCancel()
            }
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [isOpen, isSaving, onCancel])

    if (!isOpen) {
        return null
    }

    const handleSubmit = (event: React.FormEvent) => {
        event.preventDefault()
        if (!isSaving) {
            void onConfirmSave()
        }
    }

    return (
        <div
            className='save editor-save-backdrop'
            role='dialog'
            aria-modal='true'
            aria-labelledby='editor-save-modal-title'
            onClick={() => {
                if (!isSaving) {
                    onCancel()
                }
            }}
        >
            <form
                className='form editor-save-form'
                onClick={event => event.stopPropagation()}
                onSubmit={handleSubmit}
            >
                <div className='editor-save-header'>
                    <h2 id='editor-save-modal-title'>Save Snapshot</h2>
                    <span className='editor-version-preview'>v{formatSemVer(nextSemVer)}</span>
                </div>

                <div className='editor-save-meta'>
                    <span>{baseVersionLabel ? `Based on v${baseVersionLabel}` : 'New idea branch'}</span>
                    <span>{pendingOperationsCount} new change{pendingOperationsCount === 1 ? '' : 's'}</span>
                </div>

                <div className='text'>
                    <label htmlFor='editor-version-description'>Snapshot name (optional)</label>
                    <input
                        id='editor-version-description'
                        ref={inputRef}
                        className='button fill lightgray'
                        placeholder='Describe what you built (e.g. Added wings)...'
                        disabled={isSaving}
                        value={description}
                        onChange={event => onDescriptionChange(event.currentTarget.value)}
                    />
                </div>

                <details className='editor-save-advanced'>
                    <summary>Advanced (Version number v{formatSemVer(nextSemVer)})</summary>
                    <div className='number editor-bump-group' role='radiogroup' aria-label='Version increment'>
                        {BUMP_OPTIONS.map(option => (
                            <label
                                key={option.value}
                                className={`editor-bump-option ${bump === option.value ? 'selected' : ''}`}
                            >
                                <input
                                    type='radio'
                                    name='number'
                                    value={option.value}
                                    checked={bump === option.value}
                                    disabled={isSaving}
                                    onChange={() => onBumpChange(option.value)}
                                />
                                <span>{option.label}</span>
                            </label>
                        ))}
                    </div>
                </details>

                {errorMessage && (
                    <div className='editor-save-error' role='alert'>
                        <ConflictIcon/>
                        <span>{errorMessage}</span>
                    </div>
                )}

                <div className='action'>
                    <button type='submit' className='button fill green editor-icon-btn' disabled={isSaving}>
                        <SaveIcon/>
                        <span>{isSaving ? 'Saving...' : 'Save Snapshot'}</span>
                    </button>
                    <button
                        type='button'
                        className='button stroke green editor-icon-btn'
                        disabled={isSaving}
                        onClick={onCancel}
                    >
                        <AbortIcon/>
                        <span>Cancel</span>
                    </button>
                </div>
            </form>
        </div>
    )
}
