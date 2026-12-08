import * as React from 'react'

import { SyncGap } from '../../functions/compareSync'
import { LinkIcon, UnlinkIcon } from '../icons/EditorIcons'

export interface CompareSyncToggleProps {
    linked: boolean
    disabled: boolean
    disabledTitle?: string
    labelA: string
    labelB: string
    gaps: SyncGap[]
    onToggle: () => void
}

function formatSyncGapText(gap: SyncGap, labelA: string, labelB: string): string {
    switch (gap.reason) {
        case 'only-in-a':
            return `${gap.label} — only in ${labelA}`
        case 'only-in-b':
            return `${gap.label} — only in ${labelB}`
        case 'rule-blocked':
            return `${gap.label} — blocked by a rule`
        case 'different-choice':
            return `${gap.label} — chosen on one side only`
    }
}

export const CompareSyncToggle: React.FC<CompareSyncToggleProps> = ({
    linked,
    disabled,
    disabledTitle,
    labelA,
    labelB,
    gaps,
    onToggle
}) => {
    const [popoverOpen, setPopoverOpen] = React.useState(false)
    const wrapRef = React.useRef<HTMLDivElement>(null)

    React.useEffect(() => {
        if (gaps.length === 0 && popoverOpen) {
            setPopoverOpen(false)
        }
    }, [gaps.length, popoverOpen])

    React.useEffect(() => {
        if (!popoverOpen || typeof document === 'undefined') {
            return undefined
        }
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setPopoverOpen(false)
            }
        }
        const handleMouseDown = (event: MouseEvent) => {
            const target = event.target as Node | null
            if (wrapRef.current && target && !wrapRef.current.contains(target)) {
                setPopoverOpen(false)
            }
        }
        document.addEventListener('keydown', handleKeyDown)
        document.addEventListener('mousedown', handleMouseDown)
        return () => {
            document.removeEventListener('keydown', handleKeyDown)
            document.removeEventListener('mousedown', handleMouseDown)
        }
    }, [popoverOpen])

    const gapCountLabel = gaps.length === 1
        ? '1 choice difference between versions'
        : `${gaps.length} choice differences between versions`

    return (
        <div ref={wrapRef} className='compare-sync-toggle-wrap'>
            <button
                type='button'
                className={`compare-toolbar-btn compare-sync-toggle${linked ? ' active' : ' is-unlinked'}`}
                aria-pressed={linked}
                disabled={disabled}
                aria-label={`Link choices between ${labelA} and ${labelB}`}
                title={disabled
                    ? (disabledTitle || 'No choices to link')
                    : (linked
                        ? 'Choices are linked — click to choose separately'
                        : 'Choose separately — click to link')}
                onClick={onToggle}
            >
                {linked ? <LinkIcon/> : <UnlinkIcon/>}
            </button>

            {gaps.length > 0 && (
                <button
                    type='button'
                    className='compare-sync-gap-badge'
                    aria-expanded={popoverOpen}
                    aria-label={gapCountLabel}
                    title={gapCountLabel}
                    onClick={() => setPopoverOpen(prev => !prev)}
                >
                    {gaps.length}
                </button>
            )}

            {popoverOpen && gaps.length > 0 && (
                <div className='compare-sync-gap-popover' role='region' aria-label='Choice differences'>
                    <div className='compare-sync-gap-popover-title'>Choice differences</div>
                    <ul className='compare-sync-gap-list'>
                        {gaps.map((gap, index) => (
                            <li key={`${gap.featureId}:${gap.reason}:${index}`} className='compare-sync-gap-item'>
                                {formatSyncGapText(gap, labelA, labelB)}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    )
}
