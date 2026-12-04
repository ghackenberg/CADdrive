import * as React from 'react'

import { Modal } from './Modal'
import { ConflictIcon, InfoIcon } from '../icons/EditorIcons'

export type NoticeDialogTone = 'info' | 'warning' | 'error'

export interface NoticeDialogProps {
    open: boolean
    onClose: () => void
    title: React.ReactNode
    subtitle?: React.ReactNode
    message?: React.ReactNode
    buttonLabel?: string
    tone?: NoticeDialogTone
    dismissOnBackdrop?: boolean
    portal?: boolean
    children?: React.ReactNode
}

export const NoticeDialog: React.FC<NoticeDialogProps> = ({
    open,
    onClose,
    title,
    subtitle,
    message,
    buttonLabel = 'OK',
    tone = 'info',
    dismissOnBackdrop = true,
    portal = true,
    children
}) => {
    const okButtonRef = React.useRef<HTMLButtonElement>(null)
    const buttonColor = tone === 'error' ? 'red' : (tone === 'warning' ? 'black' : 'blue')

    const titleIcon = (
        <span className={`app-notice-header-icon app-notice-header-icon--${tone}`} aria-hidden='true'>
            {tone === 'info' ? <InfoIcon size={16}/> : <ConflictIcon size={16}/>}
        </span>
    )

    return (
        <Modal
            open={open}
            onClose={onClose}
            variant='dialog'
            size='sm'
            surface='notice'
            tone={tone}
            title={title}
            titleIcon={titleIcon}
            subtitle={subtitle}
            dismissOnBackdrop={dismissOnBackdrop}
            portal={portal}
            className='app-notice-dialog'
            initialFocusRef={okButtonRef}
            footer={
                <button
                    ref={okButtonRef}
                    type='button'
                    className={`button fill ${buttonColor} editor-icon-btn`}
                    onClick={onClose}
                >
                    <span>{buttonLabel}</span>
                </button>
            }
        >
            <div className='app-modal-fields'>
                {message ? <div className='app-notice-message'>{message}</div> : null}
                {children}
            </div>
        </Modal>
    )
}
