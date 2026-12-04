import * as React from 'react'
import * as ReactDOM from 'react-dom'

import { useModalBehavior } from '../../hooks/useModalBehavior'
import { CloseIcon } from '../icons/EditorIcons'

export type ModalVariant = 'dialog' | 'sheet' | 'drawer-left'
export type ModalSize = 'sm' | 'md' | 'lg'

export interface ModalProps {
    open: boolean
    onClose: () => void
    title: React.ReactNode
    subtitle?: React.ReactNode
    variant?: ModalVariant
    size?: ModalSize
    busy?: boolean
    portal?: boolean
    className?: string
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
    subtitle,
    variant = 'dialog',
    size = 'md',
    busy = false,
    portal = true,
    className,
    closeLabel = 'Close',
    hideHeader = false,
    footer,
    initialFocusRef,
    children
}) => {
    const titleIdRef = React.useRef<string>('')
    if (!titleIdRef.current) {
        modalHeadingCounter += 1
        titleIdRef.current = `app-modal-title-${modalHeadingCounter}`
    }

    const dialogRef = React.useRef<HTMLDivElement>(null)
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
        dialogRef,
        portalRootRef,
        initialFocusRef
    })

    if (!open) {
        return null
    }

    const modalClasses = [
        'app-modal',
        `app-modal--${variant}`,
        variant === 'dialog' ? `app-modal--${size}` : '',
        className || ''
    ].filter(Boolean).join(' ')

    const content = (
        <div
            className={`app-modal-backdrop app-modal-backdrop--${variant}`}
            onPointerDown={handleBackdropPointerDown}
            onPointerUp={handleBackdropPointerUp}
        >
            <div
                ref={dialogRef}
                role='dialog'
                aria-modal='true'
                aria-labelledby={titleIdRef.current}
                tabIndex={-1}
                className={modalClasses}
            >
                {hideHeader ? (
                    <h2 id={titleIdRef.current} className='app-modal-sr-only'>{title}</h2>
                ) : (
                    <div className='app-modal-header'>
                        <div className='app-modal-heading'>
                            <h2 id={titleIdRef.current} className='app-modal-title'>{title}</h2>
                            {subtitle ? <p className='app-modal-subtitle'>{subtitle}</p> : null}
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
            </div>
        </div>
    )

    if (portalNode) {
        return ReactDOM.createPortal(content, portalNode)
    }

    return content
}
