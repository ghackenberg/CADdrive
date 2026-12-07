import * as React from 'react'

import { ModelGraphNodeKind } from '../../functions/modelNodeKind'
import {
    BoneNodeIcon,
    CameraNodeIcon,
    ChevronDownIcon,
    ChevronRightIcon,
    ChoiceNodeIcon,
    DesignConfigIcon,
    EditorIconProps,
    ExcludesIcon,
    LineNodeIcon,
    LockIcon,
    ObjectNodeIcon,
    PartGroupIcon,
    PartIcon,
    RequiresIcon,
    RuleConstraintIcon,
    SubmodelRefIcon,
    TreeIcon,
    VariantOptionalIcon,
    VariantOrIcon,
    VariantXorIcon
} from '../icons/EditorIcons'

export const NODE_TYPE_META: Record<ModelGraphNodeKind, {
    label: string
    Icon: React.FC<EditorIconProps>
}> = {
    root: { label: 'Model', Icon: TreeIcon },
    design: { label: 'Design', Icon: DesignConfigIcon },
    rule: { label: 'Rule', Icon: RuleConstraintIcon },
    requires: { label: 'Requires', Icon: RequiresIcon },
    excludes: { label: 'Excludes', Icon: ExcludesIcon },
    choice: { label: 'Choice', Icon: ChoiceNodeIcon },
    'choice-xor': { label: 'Pick 1 Variant Group', Icon: VariantXorIcon },
    'choice-or': { label: 'Pick 1+ Variant Group', Icon: VariantOrIcon },
    'choice-mandatory': { label: 'Always Included', Icon: LockIcon },
    'choice-optional': { label: 'Optional Variant', Icon: VariantOptionalIcon },
    group: { label: 'Brick Group', Icon: PartGroupIcon },
    submodel: { label: 'Submodel / Reference', Icon: SubmodelRefIcon },
    part: { label: 'Part', Icon: PartIcon },
    line: { label: 'Line', Icon: LineNodeIcon },
    bone: { label: 'Bone', Icon: BoneNodeIcon },
    camera: { label: 'Camera', Icon: CameraNodeIcon },
    object: { label: 'Object', Icon: ObjectNodeIcon }
}

export interface ModelNodeTypeIconProps {
    kind: ModelGraphNodeKind
    className?: string
    title?: string
}

export const ModelNodeTypeIcon: React.FC<ModelNodeTypeIconProps> = ({
    kind,
    className,
    title
}) => {
    const meta = NODE_TYPE_META[kind]
    const Icon = meta.Icon
    return (
        <span
            className={[
                'model-tree-type-icon',
                'model-graph-type-icon',
                `type-${kind}`,
                className || ''
            ].filter(Boolean).join(' ')}
            title={title ?? meta.label}
            aria-hidden='true'
        >
            <Icon/>
        </span>
    )
}

export interface ModelTreeToggleButtonProps {
    expanded: boolean
    label: string
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => void
    className?: string
    title?: string
}

export const ModelTreeToggleButton: React.FC<ModelTreeToggleButtonProps> = ({
    expanded,
    label,
    onClick,
    className,
    title
}) => {
    const actionLabel = expanded ? `Collapse ${label}` : `Expand ${label}`
    return (
        <button
            type='button'
            className={['model-tree-toggle-btn', className || ''].filter(Boolean).join(' ')}
            aria-expanded={expanded}
            aria-label={actionLabel}
            title={title ?? actionLabel}
            onClick={onClick}
        >
            {expanded ? <ChevronDownIcon/> : <ChevronRightIcon/>}
        </button>
    )
}

export interface ModelTreeNodeShellProps {
    nodeClassName?: string
    rowWrapClassName?: string
    rowClassName?: string
    rowRef?: React.Ref<HTMLDivElement>
    rowAriaCurrent?: 'true' | 'false' | 'page' | 'step' | 'location' | 'date' | 'time'
    onRowClick?: React.MouseEventHandler<HTMLDivElement>
    onRowDragEnter?: React.DragEventHandler<HTMLDivElement>
    onRowDragOver?: React.DragEventHandler<HTMLDivElement>
    onRowDragLeave?: React.DragEventHandler<HTMLDivElement>
    onRowDrop?: React.DragEventHandler<HTMLDivElement>
    rowContent: React.ReactNode
    children?: React.ReactNode
}

export const ModelTreeNodeShell: React.FC<ModelTreeNodeShellProps> = ({
    nodeClassName,
    rowWrapClassName,
    rowClassName,
    rowRef,
    rowAriaCurrent,
    onRowClick,
    onRowDragEnter,
    onRowDragOver,
    onRowDragLeave,
    onRowDrop,
    rowContent,
    children
}) => (
    <div className={['model-tree-node', nodeClassName || ''].filter(Boolean).join(' ')}>
        <div className={['model-tree-row-wrap', rowWrapClassName || ''].filter(Boolean).join(' ')}>
            <div
                ref={rowRef}
                className={['model-tree-row', rowClassName || ''].filter(Boolean).join(' ')}
                aria-current={rowAriaCurrent}
                onClick={onRowClick}
                onDragEnter={onRowDragEnter}
                onDragOver={onRowDragOver}
                onDragLeave={onRowDragLeave}
                onDrop={onRowDrop}
            >
                {rowContent}
            </div>
        </div>
        {children}
    </div>
)
