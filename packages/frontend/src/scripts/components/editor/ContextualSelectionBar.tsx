import * as React from 'react'

import { Material } from 'three'

import { getMaterialColor } from '../../functions/materialColor'
import { CheckIcon, CloseIcon, ColorChangeIcon, DeleteIcon, DuplicateIcon } from '../icons/EditorIcons'
import { Toolbar, ToolbarButton, ToolbarGroup, ToolbarSeparator } from '../toolbar/Toolbar'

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
            return 'var(--border-control-hover, #9ca3af)'
        }
        try {
            return getMaterialColor(selectedMaterial)
        } catch {
            return 'var(--border-control-hover, #9ca3af)'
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
            <ToolbarButton
                icon={(
                    <>
                        <span className='editor-swatch-dot' style={{ backgroundColor: activeColor }}/>
                        <ColorChangeIcon/>
                    </>
                )}
                label={label}
                active={open}
                expanded={open}
                ariaHaspopup='dialog'
                title={`${title}: ${activeName}`}
                ariaLabel={label ? undefined : `${title}: ${activeName}`}
                className='editor-swatch-trigger'
                onClick={event => {
                    event.stopPropagation()
                    setOpen(prev => !prev)
                }}
            />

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
                                    let backgroundColor = 'var(--surface-hover, #cccccc)'
                                    let borderColor = 'var(--border-control-hover, #888888)'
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
        <Toolbar label='Selected part actions' className='editor-contextual-bar'>
            <ToolbarGroup label='Selected part' className='editor-selection-summary-group'>
                <span className='editor-selection-badge' title={summary}>
                    {summary}
                </span>
            </ToolbarGroup>

            <ToolbarSeparator className='editor-selection-summary-separator'/>

            <ToolbarGroup label='Part editing actions'>
                <ColorSwatchPopover
                    availableMaterials={availableMaterials}
                    selectedMaterial={selectedMaterial}
                    onSelectMaterial={onSelectColor}
                    label='Color'
                    title='Change selected part color'
                    placement='top'
                    align='center'
                />

                <ToolbarButton
                    icon={<DuplicateIcon/>}
                    label='Duplicate'
                    variant='info'
                    title='Duplicate selection (Ctrl+C / Ctrl+V)'
                    ariaLabel='Duplicate selection'
                    onClick={onDuplicate}
                />

                <ToolbarButton
                    icon={<DeleteIcon/>}
                    label='Delete'
                    variant='danger'
                    title='Delete selection (Del)'
                    ariaLabel='Delete selection'
                    onClick={onDelete}
                />
            </ToolbarGroup>

            {extraActions && (
                <>
                    <ToolbarSeparator/>
                    <ToolbarGroup label='Context actions' className='editor-contextual-extra-actions'>
                        {extraActions}
                    </ToolbarGroup>
                </>
            )}

            <ToolbarSeparator/>

            <ToolbarGroup label='Selection controls'>
                <ToolbarButton
                    icon={<CloseIcon/>}
                    variant='subtle'
                    title='Clear selection (Esc)'
                    ariaLabel='Clear selection'
                    onClick={onClearSelection}
                />
            </ToolbarGroup>
        </Toolbar>
    )
}
