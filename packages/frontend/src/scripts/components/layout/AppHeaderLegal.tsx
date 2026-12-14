import * as React from 'react'

import { MOBILE_MEDIA_QUERY, useMediaQuery } from '../../hooks/useMediaQuery'
import { PrivacySettingsModal } from '../dialogs/PrivacySettingsModal'
import { ChevronDownIcon, InfoIcon } from '../icons/EditorIcons'
import { Modal } from '../modal/Modal'
import { LEGAL_COPYRIGHT, LEGAL_LINKS } from '../snippets/LegalFooter'

export const AppHeaderLegal: React.FC = () => {
    const isMobile = useMediaQuery(MOBILE_MEDIA_QUERY)
    const [open, setOpen] = React.useState(false)
    const [privacyOpen, setPrivacyOpen] = React.useState(false)
    const containerRef = React.useRef<HTMLDivElement>(null)
    const triggerRef = React.useRef<HTMLButtonElement>(null)

    React.useEffect(() => {
        if (!open || isMobile || typeof document === 'undefined') {
            return undefined
        }

        const handlePointerDown = (event: PointerEvent) => {
            if (containerRef.current && event.target instanceof Node && !containerRef.current.contains(event.target)) {
                setOpen(false)
            }
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault()
                setOpen(false)
                triggerRef.current?.focus()
            }
        }

        document.addEventListener('pointerdown', handlePointerDown)
        document.addEventListener('keydown', handleKeyDown)
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown)
            document.removeEventListener('keydown', handleKeyDown)
        }
    }, [open, isMobile])

    const renderMenuLinks = (includeHeader: boolean) => (
        <div className='app-profile-menu-list'>
            {includeHeader && (
                <>
                    <div className='app-profile-menu-identity'>
                        <strong className='app-profile-menu-name'>CADdrive</strong>
                        <span className='app-profile-menu-email'>{LEGAL_COPYRIGHT}</span>
                    </div>
                    <div className='app-profile-menu-divider' role='separator'/>
                </>
            )}
            {LEGAL_LINKS.map(link => (
                <a
                    key={link.href}
                    href={link.href}
                    target='_blank'
                    rel='noopener noreferrer'
                    role='menuitem'
                    className='app-profile-menu-item'
                    onClick={() => setOpen(false)}
                >
                    <span>{link.label}</span>
                </a>
            ))}
            <div className='app-profile-menu-divider' role='separator'/>
            <button
                type='button'
                role='menuitem'
                className='app-profile-menu-item'
                onClick={() => {
                    setOpen(false)
                    setPrivacyOpen(true)
                }}
            >
                <span>Privacy settings</span>
            </button>
        </div>
    )

    return (
        <div className='app-header-legal' ref={containerRef}>
            <button
                ref={triggerRef}
                type='button'
                className='app-header-icon-btn app-header-legal-trigger'
                aria-haspopup='menu'
                aria-expanded={open}
                aria-label='Legal and copyright information'
                title={`Legal (${LEGAL_COPYRIGHT})`}
                onClick={() => setOpen(prev => !prev)}
            >
                <InfoIcon size={16}/>
                <span className='app-header-legal-label'>Legal</span>
                <ChevronDownIcon size={13} className='app-header-legal-chevron'/>
            </button>

            {open && !isMobile && (
                <div className='app-profile-popover app-legal-popover' role='menu' aria-label='Legal and copyright'>
                    {renderMenuLinks(true)}
                </div>
            )}

            {open && isMobile && (
                <Modal
                    open={open}
                    onClose={() => setOpen(false)}
                    variant='sheet'
                    title='CADdrive'
                    subtitle={LEGAL_COPYRIGHT}
                >
                    <div role='menu' aria-label='Legal and copyright'>
                        {renderMenuLinks(false)}
                    </div>
                </Modal>
            )}
            <PrivacySettingsModal
                open={privacyOpen}
                onClose={() => setPrivacyOpen(false)}
            />
        </div>
    )
}
