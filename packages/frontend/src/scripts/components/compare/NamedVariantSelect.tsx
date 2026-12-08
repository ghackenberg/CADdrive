import * as React from 'react'

import { VariantsIcon } from '../icons/EditorIcons'

export interface NamedVariantOptionItem {
    id: string
    name: string
    hasChange?: boolean
}

export interface NamedVariantSelectProps {
    classPrefix: string
    variants: ReadonlyArray<NamedVariantOptionItem>
    selectedVariantId: string | null
    onSelectVariant?: (variantId: string) => void
    disabled?: boolean
    ariaLabel?: string
    regionAriaLabel?: string
    trailing?: React.ReactNode
}

export const NamedVariantSelect: React.FC<NamedVariantSelectProps> = ({
    classPrefix,
    variants,
    selectedVariantId,
    onSelectVariant,
    disabled = false,
    ariaLabel = 'Named variant',
    regionAriaLabel = 'Named variants',
    trailing
}) => {
    const hasVariants = variants.length > 0
    const matchedVariant = selectedVariantId
        ? variants.find(variant => variant.id === selectedVariantId)
        : undefined

    const isCustomMix = !matchedVariant
    const selectValue = matchedVariant ? matchedVariant.id : ''
    const isSelectDisabled = Boolean(disabled) || !hasVariants || !onSelectVariant
    const selectTitle = isCustomMix
        ? 'Unsaved custom mix'
        : `Viewing design: ${matchedVariant?.name ?? ''}`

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
                            onSelectVariant?.(nextValue)
                        }}
                    >
                        {isCustomMix && (
                            <option value='' disabled>
                                {hasVariants ? 'Custom mix' : 'Custom mix (no saved variants)'}
                            </option>
                        )}

                        {variants.map(variant => (
                            <option key={variant.id} value={variant.id}>
                                {variant.hasChange ? `${variant.name} ●` : variant.name}
                            </option>
                        ))}
                    </select>
                </div>
                {trailing}
            </div>
        </div>
    )
}
