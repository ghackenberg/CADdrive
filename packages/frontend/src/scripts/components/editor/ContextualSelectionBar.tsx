import * as React from 'react'

import { Material } from 'three'

import { getMaterialColor } from '../../loaders/ldraw'
import { CheckIcon, CloseIcon, ColorChangeIcon, DeleteIcon, DuplicateIcon } from '../icons/EditorIcons'

export interface ColorSwatchPopoverProps {
    availableMaterials?: Material[]
    selectedMaterial?: Material
    onSelectMaterial: (material: Material, event: React.MouseEvent) => void
    label?: string
    title?: string
    placement?: 'top' | 'bottom'
    align?: 'left' | 'center' | 'right'
}

export const ColorSwatchPopover: React.FC<ColorSwatchPopoverProps> = ({
    availableMaterials,
    selectedMaterial,
    onSelectMaterial,
    label,
    title = 'Choose part color',
    placement = 'top',
    align = 'center'
}) => {
    const [open, setOpen] = React.useState(false)
    const [filter, setFilter] = React.useState('')
    const containerRef = React.useRef<HTMLDivElement>(null)

    React.useEffect(() => {
        if (!open) {
            return undefined
        }
        const handlePointerDown = (event: PointerEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setOpen(false)
            }
        }
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpen(false)
            }
        }
        window.addEventListener('pointerdown', handlePointerDown)
        window.addEventListener('keydown', handleKeyDown)
        return () => {
            window.removeEventListener('pointerdown', handlePointerDown)
            window.removeEventListener('keydown', handleKeyDown)
        }
    }, [open])

    const activeColor = React.useMemo(() => {
        if (!selectedMaterial) {
            return '#9ca3af'
        }
        try {
            return getMaterialColor(selectedMaterial)
        } catch {
            return '#9ca3af'
        }
    }, [selectedMaterial])

    const activeName = selectedMaterial?.name ? selectedMaterial.name.trim() : 'Color'

    const filteredMaterials = React.useMemo(() => {
        if (!availableMaterials) {
            return []
        }
        const q = filter.trim().toLowerCase()
        if (!q) {
            return availableMaterials
        }
        return availableMaterials.filter(mat => {
            const name = (mat.name || '').toLowerCase()
            const code = String(mat.userData?.code ?? '').toLowerCase()
            return name.includes(q) || code.includes(q)
        })
    }, [availableMaterials, filter])

    return (
        <div className='editor-swatch-wrapper' ref={containerRef}>
            <button
                type='button'
                className={`button fill white editor-icon-btn editor-swatch-trigger ${open ? 'active' : ''}`}
                title={`${title}: ${activeName}`}
                aria-expanded={open}
                aria-haspopup='dialog'
                onClick={event => {
                    event.stopPropagation()
                    setOpen(prev => !prev)
                }}
            >
                <span className='editor-swatch-dot' style={{ backgroundColor: activeColor }}/>
                <ColorChangeIcon/>
                {label && <span className='editor-swatch-label'>{label}</span>}
            </button>

            {open && (
                <div
                    className={`editor-swatch-popover placement-${placement} align-${align}`}
                    role='dialog'
                    aria-label='LDraw color palette'
                    onClick={event => event.stopPropagation()}
                >
                    <div className='editor-swatch-popover-head'>
                        <span className='editor-swatch-popover-title'>{activeName}</span>
                        <button
                            type='button'
                            className='editor-popover-close'
                            aria-label='Close color palette'
                            onClick={() => setOpen(false)}
                        >
                            <CloseIcon/>
                        </button>
                    </div>
                    <div className='editor-swatch-search'>
                        <input
                            type='search'
                            placeholder='Filter color...'
                            value={filter}
                            onChange={event => setFilter(event.currentTarget.value)}
                        />
                    </div>
                    <div className='editor-swatch-grid'>
                        {availableMaterials ? (
                            filteredMaterials.length > 0 ? (
                                filteredMaterials.map(mat => {
                                    const code = mat.userData?.code
                                    const matName = mat.name ? mat.name.trim() : String(code)
                                    const isSelected = Boolean(selectedMaterial && code === selectedMaterial.userData?.code)
                                    let backgroundColor = '#cccccc'
                                    let borderColor = '#888888'
                                    try {
                                        backgroundColor = getMaterialColor(mat)
                                        if (mat.userData?.edgeMaterial) {
                                            borderColor = getMaterialColor(mat.userData.edgeMaterial)
                                        }
                                    } catch {
                                        // fallback colors
                                    }
                                    return (
                                        <button
                                            key={String(code)}
                                            type='button'
                                            title={matName}
                                            aria-label={matName}
                                            aria-pressed={isSelected}
                                            className={`editor-swatch-cell ${isSelected ? 'selected' : ''}`}
                                            style={{ backgroundColor, borderColor }}
                                            onClick={event => {
                                                onSelectMaterial(mat, event)
                                                setOpen(false)
                                            }}
                                        >
                                            {isSelected && <CheckIcon/>}
                                        </button>
                                    )
                                })
                            ) : (
                                <span className='editor-empty-hint'>No matching colors</span>
                            )
                        ) : (
                            <span className='editor-empty-hint'>Loading materials...</span>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}

export interface ContextualSelectionBarProps {
    selectedCount: number
    selectedPartLabel?: string
    availableMaterials?: Material[]
    selectedMaterial?: Material
    onSelectColor: (material: Material, event: React.MouseEvent) => void
    onDuplicate: () => void
    onDelete: () => void
    onClearSelection: () => void
    extraActions?: React.ReactNode
}

export const ContextualSelectionBar: React.FC<ContextualSelectionBarProps> = ({
    selectedCount,
    selectedPartLabel,
    availableMaterials,
    selectedMaterial,
    onSelectColor,
    onDuplicate,
    onDelete,
    onClearSelection,
    extraActions
}) => {
    if (selectedCount <= 0) {
        return null
    }

    const summary = selectedCount === 1 && selectedPartLabel
        ? selectedPartLabel
        : `${selectedCount} selected`

    return (
        <div className='editor-contextual-bar' role='toolbar' aria-label='Selected part actions'>
            <span className='editor-selection-badge' title={summary}>
                {summary}
            </span>

            <ColorSwatchPopover
                availableMaterials={availableMaterials}
                selectedMaterial={selectedMaterial}
                onSelectMaterial={onSelectColor}
                label='Color'
                title='Change selected part color'
                placement='top'
                align='center'
            />

            <button
                type='button'
                className='button fill blue editor-icon-btn'
                title='Duplicate selection (Ctrl+C / Ctrl+V)'
                aria-label='Duplicate selection'
                onClick={onDuplicate}
            >
                <DuplicateIcon/>
                <span className='editor-btn-label'>Duplicate</span>
            </button>

            <button
                type='button'
                className='button fill red editor-icon-btn'
                title='Delete selection (Del)'
                aria-label='Delete selection'
                onClick={onDelete}
            >
                <DeleteIcon/>
                <span className='editor-btn-label'>Delete</span>
            </button>

            {extraActions}

            <button
                type='button'
                className='button fill lightgray editor-icon-btn'
                title='Clear selection (Esc)'
                aria-label='Clear selection'
                onClick={onClearSelection}
            >
                <CloseIcon/>
            </button>
        </div>
    )
}
