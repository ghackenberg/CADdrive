import * as React from 'react'

export interface LegalLinkItem {
    label: string
    href: string
}

export const LEGAL_COPYRIGHT = '© 2023–2026 FHOOE'

export const LEGAL_LINKS: readonly LegalLinkItem[] = [
    { label: 'About', href: 'https://caddrive.org/' },
    { label: 'Terms', href: 'https://caddrive.org/en/terms/' },
    { label: 'Privacy', href: 'https://caddrive.org/en/privacy/' },
    { label: 'Imprint', href: 'https://caddrive.org/en/imprint/' }
]

export const LegalFooter = () => {
    return (
        <div className='footer'>
            <span>{LEGAL_COPYRIGHT}</span>
            {LEGAL_LINKS.map(link => (
                <a key={link.href} href={link.href} target='_blank' rel='noopener noreferrer'>
                    {link.label}
                </a>
            ))}
        </div>
    )
}