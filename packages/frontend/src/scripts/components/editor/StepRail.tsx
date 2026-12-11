import * as React from 'react'

import { ArrowDownIcon, ArrowUpIcon } from '../icons/EditorIcons'

export interface StepRailProps {
    dotTone?: 'a' | 'b' | 'other' | 'start'
    dotStyle?: React.CSSProperties
    isSelected?: boolean
    isDisabled?: boolean
    onToggle?: () => void
    toggleTitle?: string
    toggleAriaLabel?: string
}

export const StepRail: React.FC<StepRailProps> = ({
    dotTone,
    dotStyle,
    isSelected = false,
    isDisabled = false,
    onToggle,
    toggleTitle,
    toggleAriaLabel
}) => {
    const dotClasses = [
        'step-rail-dot',
        dotTone ? `is-${dotTone}` : '',
        isSelected ? 'is-selected' : '',
        isDisabled ? 'is-disabled' : ''
    ]
        .filter(Boolean)
        .join(' ')

    return (
        <div
            className='step-rail'
            aria-hidden={!onToggle ? 'true' : undefined}
            onClick={onToggle ? event => event.stopPropagation() : undefined}
            onKeyDown={onToggle ? event => event.stopPropagation() : undefined}
        >
            {onToggle ? (
                <button
                    type='button'
                    className={dotClasses}
                    style={dotStyle}
                    title={toggleTitle}
                    aria-label={toggleAriaLabel}
                    aria-pressed={!isDisabled}
                    onClick={onToggle}
                />
            ) : (
                <span className={dotClasses} style={dotStyle}/>
            )}
        </div>
    )
}

export interface StepMoveArrowsProps {
    canMoveEarlier: boolean
    canMoveLater: boolean
    onMoveEarlier: () => void
    onMoveLater: () => void
}

export const StepMoveArrows: React.FC<StepMoveArrowsProps> = ({
    canMoveEarlier,
    canMoveLater,
    onMoveEarlier,
    onMoveLater
}) => (
    <div
        className='step-rail-arrows'
        onClick={event => event.stopPropagation()}
        onKeyDown={event => event.stopPropagation()}
    >
        <button
            type='button'
            className='step-rail-arrow'
            title='Move earlier'
            aria-label='Move earlier'
            disabled={!canMoveEarlier}
            onClick={onMoveEarlier}
        >
            <ArrowUpIcon/>
        </button>
        <button
            type='button'
            className='step-rail-arrow'
            title='Move later'
            aria-label='Move later'
            disabled={!canMoveLater}
            onClick={onMoveLater}
        >
            <ArrowDownIcon/>
        </button>
    </div>
)
