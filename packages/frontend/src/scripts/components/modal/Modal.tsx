import * as React from 'react'
import * as ReactDOM from 'react-dom'

import { useModalBehavior } from '../../hooks/useModalBehavior'
import { CloseIcon } from '../icons/EditorIcons'

export type ModalVariant = 'dialog' | 'sheet' | 'drawer-left'
export type ModalSize = 'sm' | 'md' | 'lg'
export type ModalSurface = 'default' | 'form' | 'confirm' | 'notice'
export type ModalTone = 'neutral' | 'primary' | 'danger' | 'info' | 'warning' | 'error'

export interface ModalProps {
    open: boolean
    onClose: () => void
    title: React.ReactNode
    titleIcon?: React.ReactNode
    titleAdornment?: React.ReactNode
    subtitle?: React.ReactNode
    variant?: ModalVariant
    size?: ModalSize
    surface?: ModalSurface
    tone?: ModalTone
    as?: 'div' | 'form'
    onSubmit?: React.FormEventHandler<HTMLFormElement>
    busy?: boolean
    dismissOnBackdrop?: boolean
    portal?: boolean
    className?: string
    backdropClassName?: string
    closeLabel?: string
    hideHeader?: boolean
    footer?: React.ReactNode
    initialFocusRef?: React.RefObject<HTMLElement>
    children?: React.ReactNode
}

let modalHeadingCounter = 0

export const Modal: React.FC<ModalProps> = ({
    open,
    onClose,
    title,
    titleIcon,
    titleAdornment,
    subtitle,
    variant = 'dialog',
    size = 'md',
    surface,
    tone,
    as = 'div',
    onSubmit,
    busy = false,
    dismissOnBackdrop = true,
    portal = true,
    className,
    backdropClassName,
    closeLabel = 'Close',
    hideHeader = false,
    footer,
    initialFocusRef,
    children
}) => {
    const titleIdRef = React.useRef<string>('')
    const subtitleIdRef = React.useRef<string>('')
    if (!titleIdRef.current) {
        modalHeadingCounter += 1
        titleIdRef.current = `app-modal-title-${modalHeadingCounter}`
        subtitleIdRef.current = `app-modal-subtitle-${modalHeadingCounter}`
    }

    const dialogRef = React.useRef<HTMLElement>(null)
    const portalRootRef = React.useRef<HTMLDivElement | null>(null)

    const portalNode = React.useMemo(() => {
        if (portal === false || typeof document === 'undefined') {
            return null
        }
        const element = document.createElement('div')
        element.dataset['appModalPortal'] = 'true'
        return element
    }, [portal])

    portalRootRef.current = portalNode

    React.useEffect(() => {
        if (!open || !portalNode || typeof document === 'undefined') {
            return undefined
        }
        document.body.appendChild(portalNode)
        return () => {
            if (portalNode.parentNode) {
                portalNode.parentNode.removeChild(portalNode)
            }
        }
    }, [open, portalNode])

    const { handleBackdropPointerDown, handleBackdropPointerUp } = useModalBehavior({
        open,
        onClose,
        busy,
        dismissOnBackdrop,
        dialogRef,
        portalRootRef,
        initialFocusRef
    })

    if (!open) {
        return null
    }

    const resolvedSurface: ModalSurface = surface ?? (as === 'form' ? 'form' : 'default')

    const modalClasses = [
        'app-modal',
        `app-modal--${variant}`,
        variant === 'dialog' ? `app-modal--${size}` : '',
        className || '',
        resolvedSurface !== 'default' ? `app-modal--${resolvedSurface}` : '',
        tone && tone !== 'neutral' ? `app-modal--tone-${tone}` : ''
    ].filter(Boolean).join(' ')

    const backdropClasses = [
        'app-modal-backdrop',
        `app-modal-backdrop--${variant}`,
        backdropClassName || ''
    ].filter(Boolean).join(' ')

    const describedBy = !hideHeader && subtitle ? subtitleIdRef.current : undefined

    const innerContent = (
        <>
            {hideHeader ? (
                <h2 id={titleIdRef.current} className='app-modal-sr-only'>{title}</h2>
            ) : (
                <div className='app-modal-header'>
                    <div className='app-modal-heading'>
                        <div className='app-modal-title-row'>
                            {titleIcon}
                            <h2 id={titleIdRef.current} className='app-modal-title'>{title}</h2>
                            {titleAdornment}
                        </div>
                        {subtitle ? (
                            <p id={subtitleIdRef.current} className='app-modal-subtitle'>{subtitle}</p>
                        ) : null}
                    </div>
                    <button
                        type='button'
                        className='app-modal-close'
                        aria-label={closeLabel}
                        title={closeLabel}
                        disabled={busy}
                        onClick={() => {
                            if (!busy) {
                                onClose()
                            }
                        }}
                    >
                        <CloseIcon size={18}/>
                    </button>
                </div>
            )}
            <div className='app-modal-body'>{children}</div>
            {footer ? <div className='app-modal-footer'>{footer}</div> : null}
        </>
    )

    const dialogElement = as === 'form' ? (
        <form
            ref={dialogRef as React.RefObject<HTMLFormElement>}
            role='dialog'
            aria-modal='true'
            aria-labelledby={titleIdRef.current}
            aria-describedby={describedBy}
            tabIndex={-1}
            className={modalClasses}
            onSubmit={onSubmit}
        >
            {innerContent}
        </form>
    ) : (
        <div
            ref={dialogRef as React.RefObject<HTMLDivElement>}
            role='dialog'
            aria-modal='true'
            aria-labelledby={titleIdRef.current}
            aria-describedby={describedBy}
            tabIndex={-1}
            className={modalClasses}
        >
            {innerContent}
        </div>
    )

    const content = (
        <div
            className={backdropClasses}
            onPointerDown={handleBackdropPointerDown}
            onPointerUp={handleBackdropPointerUp}
        >
            {dialogElement}
        </div>
    )

    if (portalNode) {
        return ReactDOM.createPortal(content, portalNode)
    }

    return content
}

export const BaseModal = Modal
export type BaseModalProps = ModalProps
