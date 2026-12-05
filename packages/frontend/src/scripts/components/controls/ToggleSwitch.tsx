import * as React from 'react'

export type ToggleSwitchSize = 'sm' | 'md'
export type ToggleSwitchTone = 'primary' | 'info' | 'dual'
export type ToggleSwitchSurface = 'inline' | 'pill'
export type ToggleSwitchLabelPosition = 'left' | 'right'

export interface ToggleSwitchProps {
    id?: string
    checked: boolean
    onChange: (checked: boolean) => void
    label?: React.ReactNode
    description?: React.ReactNode
    labelPosition?: ToggleSwitchLabelPosition
    offLabel?: React.ReactNode
    onLabel?: React.ReactNode
    offIcon?: React.ReactNode
    onIcon?: React.ReactNode
    surface?: ToggleSwitchSurface
    size?: ToggleSwitchSize
    tone?: ToggleSwitchTone
    disabled?: boolean
    ariaLabel?: string
    ariaLabelledBy?: string
    title?: string
    className?: string
}

function hasNode(value: React.ReactNode): boolean {
    return value !== undefined && value !== null && value !== false
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
    id,
    checked,
    onChange,
    label,
    description,
    labelPosition = 'right',
    offLabel,
    onLabel,
    offIcon,
    onIcon,
    surface = 'inline',
    size = 'md',
    tone = 'primary',
    disabled = false,
    ariaLabel,
    ariaLabelledBy,
    title,
    className
}) => {
    const isDualMode = hasNode(offLabel) || hasNode(onLabel)

    const resolvedAriaLabel = ariaLabel !== undefined
        ? ariaLabel
        : isDualMode && !ariaLabelledBy && typeof offLabel === 'string' && typeof onLabel === 'string'
            ? `${offLabel} / ${onLabel}`
            : undefined

    const rootClasses = [
        'app-toggle-switch',
        isDualMode ? 'app-toggle-switch--dual' : 'app-toggle-switch--single',
        `app-toggle-switch--${size}`,
        `app-toggle-switch--${tone}`,
        `app-toggle-switch--${surface}`,
        !isDualMode && labelPosition === 'left' ? 'app-toggle-switch--label-left' : '',
        checked ? 'is-checked' : 'is-unchecked',
        disabled ? 'is-disabled' : '',
        className || ''
    ].filter(Boolean).join(' ')

    const handleToggle = () => {
        if (!disabled) {
            onChange(!checked)
        }
    }

    const handleSelectOff = () => {
        if (!disabled && checked) {
            onChange(false)
        }
    }

    const handleSelectOn = () => {
        if (!disabled && !checked) {
            onChange(true)
        }
    }

    const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
        if (disabled) {
            return
        }
        if (event.key === 'ArrowLeft') {
            event.preventDefault()
            if (checked) {
                onChange(false)
            }
        } else if (event.key === 'ArrowRight') {
            event.preventDefault()
            if (!checked) {
                onChange(true)
            }
        }
    }

    const switchButton = (
        <button
            id={id}
            type='button'
            role='switch'
            aria-checked={checked}
            aria-label={resolvedAriaLabel}
            aria-labelledby={ariaLabelledBy}
            disabled={disabled}
            className='app-toggle-switch-control'
            onClick={handleToggle}
            onKeyDown={handleKeyDown}
        >
            <span className='app-toggle-switch-track' aria-hidden='true'>
                <span className='app-toggle-switch-thumb'/>
            </span>
        </button>
    )

    if (isDualMode) {
        return (
            <div className={rootClasses} title={title}>
                <button
                    type='button'
                    className={[
                        'app-toggle-switch-option',
                        'app-toggle-switch-option-off',
                        !checked ? 'is-active' : ''
                    ].filter(Boolean).join(' ')}
                    disabled={disabled}
                    aria-pressed={!checked}
                    onClick={handleSelectOff}
                >
                    {offIcon}
                    {hasNode(offLabel) && (
                        <span className='app-toggle-switch-option-label'>{offLabel}</span>
                    )}
                </button>
                {switchButton}
                <button
                    type='button'
                    className={[
                        'app-toggle-switch-option',
                        'app-toggle-switch-option-on',
                        checked ? 'is-active' : ''
                    ].filter(Boolean).join(' ')}
                    disabled={disabled}
                    aria-pressed={checked}
                    onClick={handleSelectOn}
                >
                    {onIcon}
                    {hasNode(onLabel) && (
                        <span className='app-toggle-switch-option-label'>{onLabel}</span>
                    )}
                </button>
            </div>
        )
    }

    const hasText = hasNode(label) || hasNode(description)
    if (!hasText) {
        return (
            <span className={rootClasses} title={title}>
                {switchButton}
            </span>
        )
    }

    const textNode = (
        <span className='app-toggle-switch-text'>
            {hasNode(label) && (
                <span className='app-toggle-switch-label'>{label}</span>
            )}
            {hasNode(description) && (
                <span className='app-toggle-switch-description'>{description}</span>
            )}
        </span>
    )

    return (
        <label className={rootClasses} htmlFor={id} title={title}>
            {labelPosition === 'left' ? (
                <>
                    {textNode}
                    {switchButton}
                </>
            ) : (
                <>
                    {switchButton}
                    {textNode}
                </>
            )}
        </label>
    )
}
