import * as React from 'react'

import { VariantsIcon } from '../icons/EditorIcons'

export type NamedVariantViewModeId = 'changes-first' | 'all' | 'collage'

export interface NamedVariantOptionItem {
    id: string
    name: string
    hasChange?: boolean
}

export interface NamedVariantViewModeOption {
    id: NamedVariantViewModeId
    label: string
}

export interface NamedVariantSelectProps {
    classPrefix: string
    variants: ReadonlyArray<NamedVariantOptionItem>
    selectedVariantId: string | null
    onSelectVariant?: (variantId: string) => void
    viewModes?: ReadonlyArray<NamedVariantViewModeOption>
    activeViewMode?: NamedVariantViewModeId | null
    onSelectViewMode?: (mode: NamedVariantViewModeId) => void
    disabled?: boolean
    ariaLabel?: string
    regionAriaLabel?: string
    trailing?: React.ReactNode
}

const VIEW_MODE_VALUE_PREFIX = '__mode__:'

export const NamedVariantSelect: React.FC<NamedVariantSelectProps> = ({
    classPrefix,
    variants,
    selectedVariantId,
    onSelectVariant,
    viewModes,
    activeViewMode,
    onSelectViewMode,
    disabled = false,
    ariaLabel = 'Named variant',
    regionAriaLabel = 'Named variants',
    trailing
}) => {
    const hasVariants = variants.length > 0
    const hasViewModes = Boolean(viewModes && viewModes.length > 0)
    const matchedVariant = selectedVariantId
        ? variants.find(variant => variant.id === selectedVariantId)
        : undefined
    const matchedViewMode = hasViewModes && activeViewMode
        ? viewModes?.find(mode => mode.id === activeViewMode)
        : undefined

    const isCustomMix = hasViewModes
        ? !matchedViewMode && !matchedVariant
        : !matchedVariant

    const selectValue = hasViewModes
        ? (matchedViewMode
            ? `${VIEW_MODE_VALUE_PREFIX}${matchedViewMode.id}`
            : (matchedVariant ? matchedVariant.id : ''))
        : (matchedVariant ? matchedVariant.id : '')

    const isSelectDisabled = hasViewModes
        ? (Boolean(disabled) || (!onSelectViewMode && (!hasVariants || !onSelectVariant)))
        : (Boolean(disabled) || !hasVariants || !onSelectVariant)

    const selectTitle = hasViewModes
        ? (matchedViewMode
            ? matchedViewMode.label
            : (matchedVariant ? `Viewing design: ${matchedVariant.name}` : 'Unsaved custom mix'))
        : (isCustomMix ? 'Unsaved custom mix' : `Viewing design: ${matchedVariant?.name ?? ''}`)

    const primaryViewMode = hasViewModes
        ? viewModes?.find(mode => mode.id === 'changes-first')
        : undefined
    const secondaryViewModes = hasViewModes
        ? (viewModes ?? []).filter(mode => mode.id !== 'changes-first')
        : []

    return (
        <div className={`${classPrefix}-toolbar`} role='region' aria-label={regionAriaLabel}>
            <div className={`${classPrefix}-row`}>
                <div className={`${classPrefix}-select-wrap`}>
                    <span className={`${classPrefix}-icon`} aria-hidden='true'>
                        <VariantsIcon/>
                    </span>
                    <select
                        className={`app-toolbar-select ${classPrefix}-select${isCustomMix ? ' is-custom-mix' : ''}`}
                        aria-label={ariaLabel}
                        title={selectTitle}
                        value={selectValue}
                        disabled={isSelectDisabled}
                        onChange={event => {
                            const nextValue = event.currentTarget.value
                            if (!nextValue) {
                                return
                            }
                            if (hasViewModes && nextValue.startsWith(VIEW_MODE_VALUE_PREFIX)) {
                                const nextMode = nextValue.slice(VIEW_MODE_VALUE_PREFIX.length) as NamedVariantViewModeId
                                onSelectViewMode?.(nextMode)
                                return
                            }
                            onSelectVariant?.(nextValue)
                        }}
                    >
                        {isCustomMix && (
                            <option value='' disabled>
                                {hasVariants ? 'Custom mix' : 'Custom mix (no saved variants)'}
                            </option>
                        )}

                        {hasViewModes ? (
                            <>
                                {primaryViewMode && (
                                    <option value={`${VIEW_MODE_VALUE_PREFIX}${primaryViewMode.id}`}>
                                        {primaryViewMode.label}
                                    </option>
                                )}
                                {hasVariants && (
                                    <optgroup label='Saved variants'>
                                        {variants.map(variant => (
                                            <option key={variant.id} value={variant.id}>
                                                {variant.hasChange ? `${variant.name} ●` : variant.name}
                                            </option>
                                        ))}
                                    </optgroup>
                                )}
                                {secondaryViewModes.length > 0 && (
                                    <optgroup label='Show'>
                                        {secondaryViewModes.map(mode => (
                                            <option key={`${VIEW_MODE_VALUE_PREFIX}${mode.id}`} value={`${VIEW_MODE_VALUE_PREFIX}${mode.id}`}>
                                                {mode.label}
                                            </option>
                                        ))}
                                    </optgroup>
                                )}
                            </>
                        ) : (
                            variants.map(variant => (
                                <option key={variant.id} value={variant.id}>
                                    {variant.name}
                                </option>
                            ))
                        )}
                    </select>
                </div>
                {trailing}
            </div>
        </div>
    )
}
