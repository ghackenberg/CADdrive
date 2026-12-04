import * as React from 'react'

import { Modal } from './Modal'
import { ConflictIcon, DeleteIcon } from '../icons/EditorIcons'

export interface ConfirmDialogProps {
    open: boolean
    onClose: () => void
    onConfirm: () => void | Promise<void>
    title: React.ReactNode
    subtitle?: React.ReactNode
    message?: React.ReactNode
    confirmLabel?: string
    cancelLabel?: string
    tone?: 'danger' | 'primary'
    busy?: boolean
    dismissOnBackdrop?: boolean
    errorMessage?: string
    portal?: boolean
    children?: React.ReactNode
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
    open,
    onClose,
    onConfirm,
    title,
    subtitle,
    message,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    tone = 'danger',
    busy = false,
    dismissOnBackdrop = true,
    errorMessage,
    portal = true,
    children
}) => {
    const cancelButtonRef = React.useRef<HTMLButtonElement>(null)
    const confirmColor = tone === 'danger' ? 'red' : 'green'

    return (
        <Modal
            open={open}
            onClose={onClose}
            variant='dialog'
            size='sm'
            title={title}
            subtitle={subtitle}
            busy={busy}
            dismissOnBackdrop={dismissOnBackdrop}
            portal={portal}
            className='app-confirm-dialog'
            initialFocusRef={cancelButtonRef}
            footer={
                <>
                    <button
                        ref={cancelButtonRef}
                        type='button'
                        className='button stroke gray editor-icon-btn'
                        disabled={busy}
                        onClick={onClose}
                    >
                        <span>{cancelLabel}</span>
                    </button>
                    <button
                        type='button'
                        className={`button fill ${confirmColor} editor-icon-btn`}
                        disabled={busy}
                        onClick={() => {
                            if (!busy) {
                                void onConfirm()
                            }
                        }}
                    >
                        {tone === 'danger' ? <DeleteIcon/> : null}
                        <span>{confirmLabel}</span>
                    </button>
                </>
            }
        >
            <div className='app-modal-fields'>
                {message ? <div className='app-confirm-message'>{message}</div> : null}
                {children}
                {errorMessage ? (
                    <div className='app-modal-error' role='alert'>
                        <ConflictIcon/>
                        <span>{errorMessage}</span>
                    </div>
                ) : null}
            </div>
        </Modal>
    )
}
