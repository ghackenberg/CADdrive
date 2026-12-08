import * as React from 'react'

export interface EditorIconProps extends React.SVGProps<SVGSVGElement> {
    size?: number | string
    title?: string
}

function buildIconClassName(className?: string): string {
    const tokens = ['icon', 'editor-icon']
    if (className) {
        for (const token of className.split(/\s+/)) {
            if (token && !tokens.includes(token)) {
                tokens.push(token)
            }
        }
    }
    return tokens.join(' ')
}

function renderSvgIcon(
    props: EditorIconProps,
    children: React.ReactNode
): React.ReactElement {
    const {
        size,
        title,
        className,
        strokeWidth = 2,
        viewBox = '0 0 24 24',
        fill = 'none',
        stroke = 'currentColor',
        strokeLinecap = 'round',
        strokeLinejoin = 'round',
        ...rest
    } = props

    const hasAccessibleLabel = Boolean(title || rest['aria-label'] || rest['aria-labelledby'])

    return (
        <svg
            xmlns='http://www.w3.org/2000/svg'
            viewBox={viewBox}
            width={size}
            height={size}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinecap={strokeLinecap}
            strokeLinejoin={strokeLinejoin}
            className={buildIconClassName(className)}
            focusable='false'
            role={hasAccessibleLabel ? 'img' : undefined}
            aria-label={title || rest['aria-label']}
            aria-hidden={rest['aria-hidden'] !== undefined ? rest['aria-hidden'] : (hasAccessibleLabel ? undefined : true)}
            {...rest}
        >
            {title ? <title>{title}</title> : null}
            {children}
        </svg>
    )
}

export const SaveIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z'/>
        <polyline points='17 21 17 13 7 13 7 21'/>
        <polyline points='7 3 7 8 15 8'/>
    </>
)

export const CloseIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='18' y1='6' x2='6' y2='18'/>
        <line x1='6' y1='6' x2='18' y2='18'/>
    </>
)

export const AbortIcon = CloseIcon

export const BackIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='19' y1='12' x2='5' y2='12'/>
        <polyline points='12 19 5 12 12 5'/>
    </>
)

export const UndoIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <polyline points='9 14 4 9 9 4'/>
        <path d='M20 20v-7a4 4 0 0 0-4-4H4'/>
    </>
)

export const RedoIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <polyline points='15 14 20 9 15 4'/>
        <path d='M4 20v-7a4 4 0 0 1 4-4h12'/>
    </>
)

export const CopyIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <rect x='9' y='9' width='13' height='13' rx='2' ry='2'/>
        <path d='M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'/>
    </>
)

export const DuplicateIcon = CopyIcon

export const DeleteIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <polyline points='3 6 5 6 21 6'/>
        <path d='M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'/>
        <line x1='10' y1='11' x2='10' y2='17'/>
        <line x1='14' y1='11' x2='14' y2='17'/>
    </>
)

export const TrashIcon = DeleteIcon

export const EditIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7'/>
        <path d='M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z'/>
    </>
)

export const ArrowUpIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='12' y1='19' x2='12' y2='5'/>
        <polyline points='5 12 12 5 19 12'/>
    </>
)

export const GridUpIcon = ArrowUpIcon

export const ArrowDownIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='12' y1='5' x2='12' y2='19'/>
        <polyline points='19 12 12 19 5 12'/>
    </>
)

export const GridDownIcon = ArrowDownIcon

export const ResetGridIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='4' y1='12' x2='20' y2='12'/>
        <line x1='12' y1='2' x2='12' y2='8'/>
        <polyline points='8 4 12 8 16 4'/>
        <line x1='12' y1='22' x2='12' y2='16'/>
        <polyline points='8 20 12 16 16 20'/>
    </>
)

export const PlusIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='12' y1='5' x2='12' y2='19'/>
        <line x1='5' y1='12' x2='19' y2='12'/>
    </>
)

export const AddIcon = PlusIcon

export const MinusIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <line x1='5' y1='12' x2='19' y2='12'/>
)

export const ColorChangeIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <path d='M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z'/>
)

export const PaletteIcon = ColorChangeIcon

export const MoveIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <polyline points='5 9 2 12 5 15'/>
        <polyline points='9 5 12 2 15 5'/>
        <polyline points='15 19 12 22 9 19'/>
        <polyline points='19 9 22 12 19 15'/>
        <line x1='2' y1='12' x2='22' y2='12'/>
        <line x1='12' y1='2' x2='12' y2='22'/>
    </>
)

export const RotateIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <polyline points='23 4 23 10 17 10'/>
        <path d='M20.49 15a9 9 0 1 1-2.12-9.36L23 10'/>
    </>
)

export const ResetCameraIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M3 7V5a2 2 0 0 1 2-2h2'/>
        <path d='M17 3h2a2 2 0 0 1 2 2v2'/>
        <path d='M21 17v2a2 2 0 0 1-2 2h-2'/>
        <path d='M7 21H5a2 2 0 0 1-2-2v-2'/>
        <circle cx='12' cy='12' r='3'/>
    </>
)

export const FitViewIcon = ResetCameraIcon

export const PlacementIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='12' cy='12' r='8'/>
        <line x1='12' y1='2' x2='12' y2='6'/>
        <line x1='12' y1='18' x2='12' y2='22'/>
        <line x1='2' y1='12' x2='6' y2='12'/>
        <line x1='18' y1='12' x2='22' y2='12'/>
    </>
)

export const PartIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z'/>
        <polyline points='3.27 6.96 12 12.01 20.73 6.96'/>
        <line x1='12' y1='22.08' x2='12' y2='12'/>
    </>
)

export const CubeIcon = PartIcon

export const HistoryIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8'/>
        <polyline points='3 3 3 8 8 8'/>
        <polyline points='12 7 12 12 15 14'/>
    </>
)

export const TreeIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <rect x='3' y='3' width='6' height='6' rx='1'/>
        <rect x='15' y='3' width='6' height='6' rx='1'/>
        <rect x='15' y='15' width='6' height='6' rx='1'/>
        <path d='M6 9v6a3 3 0 0 0 3 3h6'/>
        <path d='M9 6h6'/>
    </>
)

export const SearchIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='11' cy='11' r='8'/>
        <line x1='21' y1='21' x2='16.65' y2='16.65'/>
    </>
)

export const ShowIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z'/>
        <circle cx='12' cy='12' r='3'/>
    </>
)

export const HideIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94'/>
        <path d='M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19'/>
        <path d='M14.12 14.12a3 3 0 1 1-4.24-4.24'/>
        <line x1='1' y1='1' x2='23' y2='23'/>
    </>
)

export const MergeIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='18' cy='18' r='3'/>
        <circle cx='6' cy='6' r='3'/>
        <path d='M6 21V9a9 9 0 0 0 9 9'/>
    </>
)

export const CheckIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <polyline points='20 6 9 17 4 12'/>
)

export const ConflictIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z'/>
        <line x1='12' y1='9' x2='12' y2='13'/>
        <line x1='12' y1='17' x2='12.01' y2='17'/>
    </>
)

export const InfoIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='12' cy='12' r='10'/>
        <line x1='12' y1='16' x2='12' y2='12'/>
        <line x1='12' y1='8' x2='12.01' y2='8'/>
    </>
)

export const VariantsIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='4' y1='21' x2='4' y2='14'/>
        <line x1='4' y1='10' x2='4' y2='3'/>
        <line x1='12' y1='21' x2='12' y2='12'/>
        <line x1='12' y1='8' x2='12' y2='3'/>
        <line x1='20' y1='21' x2='20' y2='16'/>
        <line x1='20' y1='12' x2='20' y2='3'/>
        <line x1='1' y1='14' x2='7' y2='14'/>
        <line x1='9' y1='8' x2='15' y2='8'/>
        <line x1='17' y1='16' x2='23' y2='16'/>
    </>
)

export const ChevronLeftIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <polyline points='15 18 9 12 15 6'/>
)

export const ChevronRightIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <polyline points='9 18 15 12 9 6'/>
)

export const ChevronUpIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <polyline points='18 15 12 9 6 15'/>
)

export const ChevronDownIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <polyline points='6 9 12 15 18 9'/>
)

export const DownloadIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4'/>
        <polyline points='7 10 12 15 17 10'/>
        <line x1='12' y1='15' x2='12' y2='3'/>
    </>
)

export const UploadIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4'/>
        <polyline points='17 8 12 3 7 8'/>
        <line x1='12' y1='3' x2='12' y2='15'/>
    </>
)

export const SettingsIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='12' cy='12' r='3'/>
        <path d='M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'/>
    </>
)

export const StabilityTestIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <rect x='6.5' y='2' width='11' height='20' rx='4.5'/>
        <circle cx='12' cy='7' r='1.9' fill='#ef4444' stroke='none'/>
        <circle cx='12' cy='12' r='1.9' fill='#facc15' stroke='none'/>
        <circle cx='12' cy='17' r='1.9' fill='#22c55e' stroke='none'/>
    </>
)

export const PlayIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <polygon points='6 4 20 12 6 20 6 4'/>
)

export const StopIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <rect x='6' y='6' width='12' height='12' rx='2'/>
)

export const PinIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M12 17v5'/>
        <path d='M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z'/>
    </>
)

export const MenuIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='3' y1='6' x2='21' y2='6'/>
        <line x1='3' y1='12' x2='21' y2='12'/>
        <line x1='3' y1='18' x2='21' y2='18'/>
    </>
)

export const MoreHorizontalIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='5' cy='12' r='1.6' fill='currentColor' stroke='none'/>
        <circle cx='12' cy='12' r='1.6' fill='currentColor' stroke='none'/>
        <circle cx='19' cy='12' r='1.6' fill='currentColor' stroke='none'/>
    </>
)

export const IssueIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='12' cy='12' r='9'/>
        <circle cx='12' cy='12' r='2' fill='currentColor' stroke='none'/>
    </>
)

export const MilestoneIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z'/>
        <line x1='4' y1='22' x2='4' y2='15'/>
    </>
)

export const BurndownIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M3 3v18h18'/>
        <polyline points='7 8 11 12 15 11 20 16'/>
    </>
)

export const WorkloadIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='6' y1='20' x2='6' y2='13'/>
        <line x1='12' y1='20' x2='12' y2='5'/>
        <line x1='18' y1='20' x2='18' y2='10'/>
    </>
)

export const BarChartIcon = WorkloadIcon

export const MembersIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2'/>
        <circle cx='9' cy='7' r='4'/>
        <path d='M23 21v-2a4 4 0 0 0-3-3.87'/>
        <path d='M16 3.13a4 4 0 0 1 0 7.75'/>
    </>
)

export const UserIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2'/>
        <circle cx='12' cy='7' r='4'/>
    </>
)

export const SignOutIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'/>
        <polyline points='16 17 21 12 16 7'/>
        <line x1='21' y1='12' x2='9' y2='12'/>
    </>
)

export const SortNeutralIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <polyline points='7 9 12 4 17 9'/>
        <polyline points='7 15 12 20 17 15'/>
    </>
)

export const SortAscIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='12' y1='19' x2='12' y2='5'/>
        <polyline points='6 11 12 5 18 11'/>
    </>
)

export const SortDescIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='12' y1='5' x2='12' y2='19'/>
        <polyline points='6 13 12 19 18 13'/>
    </>
)

export const FilterIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <polygon points='22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3'/>
)

export const GlobeIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='12' cy='12' r='10'/>
        <line x1='2' y1='12' x2='22' y2='12'/>
        <path d='M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'/>
    </>
)

export const LockIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <rect x='3' y='11' width='18' height='11' rx='2' ry='2'/>
        <path d='M7 11V7a5 5 0 0 1 10 0v4'/>
    </>
)

export const BoldIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z'/>
        <path d='M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z'/>
    </>
)

export const ItalicIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='19' y1='4' x2='10' y2='4'/>
        <line x1='14' y1='20' x2='5' y2='20'/>
        <line x1='15' y1='4' x2='9' y2='20'/>
    </>
)

export const CodeIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <polyline points='16 18 22 12 16 6'/>
        <polyline points='8 6 2 12 8 18'/>
    </>
)

export const ListBulletIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='8' y1='6' x2='21' y2='6'/>
        <line x1='8' y1='12' x2='21' y2='12'/>
        <line x1='8' y1='18' x2='21' y2='18'/>
        <circle cx='4' cy='6' r='1' fill='currentColor' stroke='none'/>
        <circle cx='4' cy='12' r='1' fill='currentColor' stroke='none'/>
        <circle cx='4' cy='18' r='1' fill='currentColor' stroke='none'/>
    </>
)

export const ListOrderedIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='10' y1='6' x2='21' y2='6'/>
        <line x1='10' y1='12' x2='21' y2='12'/>
        <line x1='10' y1='18' x2='21' y2='18'/>
        <path d='M4 6h1v4'/>
        <path d='M4 10h2'/>
        <path d='M6 18H4c0-1 2-2 2-3s-1-1.5-2-1'/>
    </>
)

export const QuoteIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z'/>
        <path d='M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z'/>
    </>
)

export const LinkIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71'/>
        <path d='M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'/>
    </>
)

export const UnlinkIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M18.84 12.25l1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71'/>
        <path d='M5.17 11.75l-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71'/>
        <line x1='2' y1='2' x2='22' y2='22'/>
    </>
)

export const PaperclipIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <path d='M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48'/>
)

export const ReplyIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <polyline points='9 17 4 12 9 7'/>
        <path d='M20 18v-2a4 4 0 0 0-4-4H4'/>
    </>
)

export const SendIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <line x1='22' y1='2' x2='11' y2='13'/>
        <polygon points='22 2 15 22 11 13 2 9 22 2'/>
    </>
)

export const DragHandleIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='9' cy='6' r='1.2' fill='currentColor'/>
        <circle cx='15' cy='6' r='1.2' fill='currentColor'/>
        <circle cx='9' cy='12' r='1.2' fill='currentColor'/>
        <circle cx='15' cy='12' r='1.2' fill='currentColor'/>
        <circle cx='9' cy='18' r='1.2' fill='currentColor'/>
        <circle cx='15' cy='18' r='1.2' fill='currentColor'/>
    </>
)

export const DesignConfigIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <polygon points='12 2 2 7 12 12 22 7 12 2'/>
        <polyline points='2 17 12 22 22 17'/>
        <polyline points='2 12 12 17 22 12'/>
    </>
)

export const RuleConstraintIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'/>
        <polyline points='9 12 11 14 15 10'/>
    </>
)

export const RequiresIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='5' cy='12' r='2'/>
        <line x1='7' y1='12' x2='19' y2='12'/>
        <polyline points='14 7 19 12 14 17'/>
    </>
)

export const ExcludesIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='12' cy='12' r='8.5'/>
        <line x1='6' y1='18' x2='18' y2='6'/>
    </>
)

export const ChoiceNodeIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='6' cy='6' r='2.5'/>
        <circle cx='18' cy='12' r='2.5'/>
        <circle cx='6' cy='18' r='2.5'/>
        <path d='M8.5 7.2L15.5 10.8'/>
        <path d='M8.5 16.8L15.5 13.2'/>
    </>
)

export const VariantXorIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M12 3v6'/>
        <path d='M12 9L5 20'/>
        <path d='M12 9l7 11'/>
        <path d='M7.5 16Q12 18.8 16.5 16'/>
    </>
)

export const VariantOrIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M12 9L7.5 16Q12 18.8 16.5 16Z' fill='currentColor' fillOpacity='0.32' stroke='none'/>
        <path d='M12 3v6'/>
        <path d='M12 9L5 20'/>
        <path d='M12 9l7 11'/>
        <path d='M7.5 16Q12 18.8 16.5 16'/>
    </>
)

export const VariantOptionalIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='12' cy='12' r='7.5' strokeDasharray='3.5 3'/>
        <circle cx='12' cy='12' r='2.5'/>
    </>
)

export const PartGroupIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <rect x='3' y='3' width='8' height='8' rx='1.5'/>
        <rect x='13' y='3' width='8' height='8' rx='1.5'/>
        <rect x='3' y='13' width='18' height='8' rx='1.5'/>
    </>
)

export const SubmodelRefIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z'/>
        <line x1='9' y1='13' x2='15' y2='13'/>
    </>
)

export const LineNodeIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <polyline points='4 18 10 10 15 14 20 6'/>
        <circle cx='4' cy='18' r='1.5'/>
        <circle cx='20' cy='6' r='1.5'/>
    </>
)

export const BoneNodeIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='6' cy='6' r='2.5'/>
        <circle cx='18' cy='18' r='2.5'/>
        <line x1='7.8' y1='7.8' x2='16.2' y2='16.2'/>
    </>
)

export const CameraNodeIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <path d='M23 7l-7 5 7 5V7z'/>
        <rect x='1' y='5' width='15' height='14' rx='2' ry='2'/>
    </>
)

export const ObjectNodeIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='12' cy='12' r='3.5'/>
        <line x1='12' y1='2' x2='12' y2='6'/>
        <line x1='12' y1='18' x2='12' y2='22'/>
        <line x1='2' y1='12' x2='6' y2='12'/>
        <line x1='18' y1='12' x2='22' y2='12'/>
    </>
)

export const OPERATION_ICON_COMPONENTS: { [type: string]: React.FC<EditorIconProps> } = {
    insert: PlusIcon,
    delete: MinusIcon,
    'color change': ColorChangeIcon,
    move: MoveIcon,
    rotate: RotateIcon,
    select: PlacementIcon,
}

export const EditorOperationIcon: React.FC<EditorIconProps & { type: string }> = ({ type, ...rest }) => {
    const Component = OPERATION_ICON_COMPONENTS[type] || PartIcon
    return <Component {...rest}/>
}

export type PushLoadBadgePreset = 'none' | 'apple' | 'book' | 'brick'

export interface PushLoadBadgeIconProps extends EditorIconProps {
    preset: PushLoadBadgePreset
}

export const PushLoadBadgeIcon: React.FC<PushLoadBadgeIconProps> = ({ preset, className, ...rest }) => {
    const mergedProps: EditorIconProps = {
        ...rest,
        viewBox: '0 0 32 32',
        className: className ? `fem-choice-svg ${className}` : 'fem-choice-svg'
    }

    if (preset === 'none') {
        return renderSvgIcon(
            mergedProps,
            <>
                <circle cx='16' cy='16' r='11' fill='var(--surface-hover)' stroke='var(--border-control-hover)' strokeWidth='2' strokeDasharray='3 3'/>
                <path d='M11 17c1.8-2.4 4.4-3.4 9-3.4-1.2 3.8-3.8 6-7.6 6.4' fill='var(--border-subtle)' stroke='var(--ink-muted)' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'/>
            </>
        )
    }
    if (preset === 'apple') {
        return renderSvgIcon(
            mergedProps,
            <>
                <path d='M16 9c0-2.5 1.5-4 4-4' fill='none' stroke='var(--accent-primary-hover)' strokeWidth='2.2' strokeLinecap='round'/>
                <path d='M16 10c-4-2-9 1-9 7 0 5.5 3.8 10 7.2 10 1 0 1.4-.4 1.8-.4s.8.4 1.8.4C21.2 27 25 22.5 25 17c0-6-5-9-9-7z' fill='var(--accent-danger-soft)' stroke='var(--accent-danger)' strokeWidth='2'/>
                <ellipse cx='12.5' cy='15' rx='1.4' ry='2.4' fill='var(--accent-danger-bg)' stroke='none'/>
            </>
        )
    }
    if (preset === 'book') {
        return renderSvgIcon(
            mergedProps,
            <>
                <rect x='6' y='7' width='19' height='18' rx='2.5' fill='var(--accent-info-border-strong)' stroke='var(--accent-info-ink)' strokeWidth='2'/>
                <line x1='10' y1='7' x2='10' y2='25' stroke='var(--accent-info-ink)' strokeWidth='2'/>
                <line x1='13' y1='13' x2='21' y2='13' stroke='var(--accent-info-bg)' strokeWidth='2' strokeLinecap='round'/>
                <line x1='13' y1='17' x2='19' y2='17' stroke='var(--accent-info-bg)' strokeWidth='2' strokeLinecap='round'/>
            </>
        )
    }
    return renderSvgIcon(
        mergedProps,
        <>
            <rect x='5' y='11' width='22' height='14' rx='2.5' fill='var(--accent-warning-soft)' stroke='var(--accent-warning-strong)' strokeWidth='2'/>
            <circle cx='11' cy='9' r='2.2' fill='var(--accent-warning-stud)' stroke='var(--accent-warning-strong)' strokeWidth='1.8'/>
            <circle cx='21' cy='9' r='2.2' fill='var(--accent-warning-stud)' stroke='var(--accent-warning-strong)' strokeWidth='1.8'/>
            <line x1='9' y1='17' x2='23' y2='17' stroke='var(--accent-warning-bg)' strokeWidth='2' strokeLinecap='round'/>
        </>
    )
}

export const SunIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <circle cx='12' cy='12' r='4'/>
        <path d='M12 2v2'/>
        <path d='M12 20v2'/>
        <path d='m4.93 4.93 1.41 1.41'/>
        <path d='m17.66 17.66 1.41 1.41'/>
        <path d='M2 12h2'/>
        <path d='M20 12h2'/>
        <path d='m6.34 17.66-1.41 1.41'/>
        <path d='m19.07 4.93-1.41 1.41'/>
    </>
)

export const MoonIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <path d='M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z'/>
)

export const SystemThemeIcon: React.FC<EditorIconProps> = props => renderSvgIcon(
    props,
    <>
        <rect x='2' y='3' width='20' height='14' rx='2'/>
        <line x1='8' y1='21' x2='16' y2='21'/>
        <line x1='12' y1='17' x2='12' y2='21'/>
    </>
)
