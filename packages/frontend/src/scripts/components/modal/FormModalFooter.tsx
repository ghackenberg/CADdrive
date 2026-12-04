import * as React from 'react'

import { SaveIcon } from '../icons/EditorIcons'

export interface FormModalReadOnlyNoticeProps {
    reason?: string
}

export const FormModalReadOnlyNotice: React.FC<FormModalReadOnlyNoticeProps> = ({ reason }) => {
    if (!reason) {
        return null
    }
    return (
        <div className='app-modal-notice' role='status'>
            <span>Read-only ({reason}).</span>
        </div>
    )
}

export interface FormModalFooterProps {
    isLoading?: boolean
    canSave: boolean
    busy?: boolean
    canSubmit?: boolean
    submitLabel: string
    busyLabel?: string
    cancelLabel?: string
    closeLabel?: string
    onClose: () => void
}

export const FormModalFooter: React.FC<FormModalFooterProps> = ({
    isLoading = false,
    canSave,
    busy = false,
    canSubmit = true,
    submitLabel,
    busyLabel,
    cancelLabel = 'Cancel',
    closeLabel = 'Close',
    onClose
}) => {
    if (isLoading || !canSave) {
        return (
            <button
                type='button'
                className='button stroke gray editor-icon-btn'
                disabled={busy}
                onClick={onClose}
            >
                <span>{closeLabel}</span>
            </button>
        )
    }

    return (
        <>
            <button
                type='button'
                className='button stroke gray editor-icon-btn'
                disabled={busy}
                onClick={onClose}
            >
                <span>{cancelLabel}</span>
            </button>
            <button
                type='submit'
                className='button fill green editor-icon-btn'
                disabled={busy || !canSubmit}
            >
                <SaveIcon/>
                <span>{busy && busyLabel ? busyLabel : submitLabel}</span>
            </button>
        </>
    )
}
