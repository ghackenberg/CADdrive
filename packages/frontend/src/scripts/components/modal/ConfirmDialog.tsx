import * as React from 'react'

import { Modal } from './Modal'
import { CheckIcon, ConflictIcon, DeleteIcon } from '../icons/EditorIcons'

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
    confirmDisabled?: boolean
    dismissOnBackdrop?: boolean
    errorMessage?: string
    onClearError?: () => void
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
    confirmDisabled = false,
    dismissOnBackdrop = true,
    errorMessage,
    onClearError,
    portal = true,
    children
}) => {
    const cancelButtonRef = React.useRef<HTMLButtonElement>(null)
    const confirmColor = tone === 'danger' ? 'red' : 'green'

    const handleClose = React.useCallback(() => {
        if (busy) {
            return
        }
        onClearError?.()
        onClose()
    }, [busy, onClearError, onClose])

    const titleIcon = (
        <span className={`app-confirm-header-icon app-confirm-header-icon--${tone}`} aria-hidden='true'>
            {tone === 'danger' ? <ConflictIcon size={16}/> : <CheckIcon size={16}/>}
        </span>
    )

    return (
        <Modal
            open={open}
            onClose={handleClose}
            variant='dialog'
            size='sm'
            surface='confirm'
            tone={tone}
            title={title}
            titleIcon={titleIcon}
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
                        onClick={handleClose}
                    >
                        <span>{cancelLabel}</span>
                    </button>
                    <button
                        type='button'
                        className={`button fill ${confirmColor} editor-icon-btn`}
                        disabled={busy || confirmDisabled}
                        onClick={() => {
                            if (!busy && !confirmDisabled) {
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
