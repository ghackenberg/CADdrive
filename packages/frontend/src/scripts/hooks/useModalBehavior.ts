import * as React from 'react'

const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
].join(', ')

const modalStack: string[] = []
let modalStackSeq = 0

function isVisibleFocusable(element: HTMLElement): boolean {
    if (element.hasAttribute('disabled') || element.getAttribute('aria-hidden') === 'true') {
        return false
    }
    return element.offsetParent !== null || element.getClientRects().length > 0
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
    const nodes = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
    return Array.from(nodes).filter(isVisibleFocusable)
}

export interface UseModalBehaviorOptions {
    open: boolean
    onClose: () => void
    busy?: boolean
    dismissOnBackdrop?: boolean
    dialogRef: React.RefObject<HTMLElement>
    portalRootRef?: React.RefObject<HTMLElement>
    initialFocusRef?: React.RefObject<HTMLElement>
}

export function useModalBehavior({
    open,
    onClose,
    busy = false,
    dismissOnBackdrop = true,
    dialogRef,
    portalRootRef,
    initialFocusRef
}: UseModalBehaviorOptions) {
    const modalIdRef = React.useRef<string>('')
    if (!modalIdRef.current) {
        modalStackSeq += 1
        modalIdRef.current = `app-modal-${modalStackSeq}`
    }

    const onCloseRef = React.useRef(onClose)
    onCloseRef.current = onClose

    const busyRef = React.useRef(busy)
    busyRef.current = busy

    const dismissOnBackdropRef = React.useRef(dismissOnBackdrop)
    dismissOnBackdropRef.current = dismissOnBackdrop

    const pointerDownOnBackdropRef = React.useRef(false)

    React.useEffect(() => {
        if (!open || typeof document === 'undefined') {
            return undefined
        }

        const modalId = modalIdRef.current
        modalStack.push(modalId)

        const previousActive = document.activeElement instanceof HTMLElement ? document.activeElement : null
        const hiddenSiblings: Array<{ element: HTMLElement; prevAriaHidden: string | null; prevInert: boolean }> = []

        const portalElement = portalRootRef?.current
        const bodyChildren = Array.from(document.body.children)
        for (const child of bodyChildren) {
            if (!(child instanceof HTMLElement)) {
                continue
            }
            if (portalElement && (child === portalElement || child.contains(portalElement))) {
                continue
            }
            if (dialogRef.current && child.contains(dialogRef.current)) {
                continue
            }
            if (child.dataset['appModalPortal'] === 'true') {
                continue
            }
            const prevAriaHidden = child.getAttribute('aria-hidden')
            const htmlChild = child as HTMLElement & { inert?: boolean }
            const prevInert = Boolean(htmlChild.inert)
            child.setAttribute('aria-hidden', 'true')
            if ('inert' in htmlChild) {
                htmlChild.inert = true
            }
            hiddenSiblings.push({ element: child, prevAriaHidden, prevInert })
        }

        const focusTimer = window.setTimeout(() => {
            if (initialFocusRef?.current && isVisibleFocusable(initialFocusRef.current)) {
                initialFocusRef.current.focus()
                return
            }
            const container = dialogRef.current
            if (!container) {
                return
            }
            const focusables = getFocusableElements(container)
            const firstFocusable = focusables[0]
            if (firstFocusable) {
                firstFocusable.focus()
            } else {
                container.focus()
            }
        }, 0)

        const handleKeyDown = (event: KeyboardEvent) => {
            const topId = modalStack[modalStack.length - 1]
            if (topId !== modalId) {
                return
            }

            if (event.key === 'Escape') {
                event.preventDefault()
                if (!busyRef.current) {
                    onCloseRef.current()
                }
                return
            }

            if (event.key === 'Tab' && dialogRef.current) {
                const focusables = getFocusableElements(dialogRef.current)
                if (focusables.length === 0) {
                    event.preventDefault()
                    dialogRef.current.focus()
                    return
                }
                const first = focusables[0]
                const last = focusables[focusables.length - 1]
                if (!first || !last) {
                    return
                }
                const active = document.activeElement
                if (event.shiftKey) {
                    if (active === first || !dialogRef.current.contains(active)) {
                        event.preventDefault()
                        last.focus()
                    }
                } else if (active === last || !dialogRef.current.contains(active)) {
                    event.preventDefault()
                    first.focus()
                }
            }
        }

        document.addEventListener('keydown', handleKeyDown)

        return () => {
            window.clearTimeout(focusTimer)
            document.removeEventListener('keydown', handleKeyDown)

            const stackIdx = modalStack.lastIndexOf(modalId)
            if (stackIdx >= 0) {
                modalStack.splice(stackIdx, 1)
            }

            for (const entry of hiddenSiblings) {
                if (entry.prevAriaHidden === null) {
                    entry.element.removeAttribute('aria-hidden')
                } else {
                    entry.element.setAttribute('aria-hidden', entry.prevAriaHidden)
                }
                const htmlEntry = entry.element as HTMLElement & { inert?: boolean }
                if ('inert' in htmlEntry) {
                    htmlEntry.inert = entry.prevInert
                }
            }

            if (previousActive && document.contains(previousActive)) {
                previousActive.focus()
            }
        }
    }, [open, dialogRef, portalRootRef, initialFocusRef])

    const handleBackdropPointerDown = React.useCallback((event: React.PointerEvent<HTMLElement>) => {
        pointerDownOnBackdropRef.current = event.target === event.currentTarget
    }, [])

    const handleBackdropPointerUp = React.useCallback((event: React.PointerEvent<HTMLElement>) => {
        if (
            dismissOnBackdropRef.current &&
            pointerDownOnBackdropRef.current &&
            event.target === event.currentTarget &&
            !busyRef.current
        ) {
            onCloseRef.current()
        }
        pointerDownOnBackdropRef.current = false
    }, [])

    return {
        handleBackdropPointerDown,
        handleBackdropPointerUp
    }
}
