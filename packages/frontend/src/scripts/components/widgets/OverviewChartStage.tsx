import * as React from 'react'

import { RotateIcon } from '../icons/EditorIcons'
import { Toolbar, ToolbarDropdown, ToolbarDropdownItem, ToolbarSpacer } from '../toolbar/Toolbar'

export type OverviewKpiTone = 'default' | 'success' | 'warning' | 'danger' | 'info'

export interface OverviewKpiItem {
    key: string
    label: string
    value: React.ReactNode
    detail?: React.ReactNode
    tone?: OverviewKpiTone
}

export interface OverviewChartStageProps {
    className?: string
    toolbarLabel?: string
    toolbarControls?: React.ReactNode
    toolbarActions?: ToolbarDropdownItem[]
    actionsMenuOpen?: boolean
    resetLabel?: string
    onResetView?: () => void
    kpis?: OverviewKpiItem[]
    emptyState?: {
        icon: React.ReactNode
        title: string
        description: string
    }
    children?: React.ReactNode
}

export function buildOverviewActionsItems(
    onResetView: (() => void) | undefined,
    toolbarActions: ToolbarDropdownItem[] = [],
    resetLabel = 'Reset view'
): ToolbarDropdownItem[] {
    const items: ToolbarDropdownItem[] = []
    if (onResetView) {
        items.push({
            key: 'reset-chart-view',
            label: resetLabel,
            icon: <RotateIcon size={16}/>,
            onSelect: onResetView
        })
    }
    if (toolbarActions.length > 0) {
        if (items.length > 0) {
            items.push({ kind: 'separator', key: 'overview-actions-separator' })
        }
        items.push(...toolbarActions)
    }
    return items
}

export const OverviewChartStage: React.FC<OverviewChartStageProps> = ({
    className,
    toolbarLabel,
    toolbarControls,
    toolbarActions = [],
    actionsMenuOpen = false,
    resetLabel = 'Reset chart view',
    onResetView,
    kpis = [],
    emptyState,
    children
}) => {
    const dropdownItems = buildOverviewActionsItems(onResetView, toolbarActions, resetLabel)
    const hasToolbar = Boolean(toolbarControls) || dropdownItems.length > 0

    return (
        <div className={['widget', 'overview_stage', className || ''].filter(Boolean).join(' ')}>
            {hasToolbar ? (
                <Toolbar label={toolbarLabel || 'Overview toolbar'}>
                    {toolbarControls}
                    {dropdownItems.length > 0 ? (
                        <>
                            <ToolbarSpacer/>
                            <ToolbarDropdown
                                label='Actions'
                                align='right'
                                defaultOpen={actionsMenuOpen}
                                items={dropdownItems}
                            />
                        </>
                    ) : null}
                </Toolbar>
            ) : null}
            <div className='overview-stage-body'>
                {emptyState ? (
                    <div className='overview-empty-card'>
                        <div className='overview-empty-icon'>{emptyState.icon}</div>
                        <h3>{emptyState.title}</h3>
                        <p>{emptyState.description}</p>
                    </div>
                ) : (
                    <>
                        {kpis.length > 0 && (
                            <div className='overview-kpi-grid'>
                                {kpis.map(kpi => (
                                    <div
                                        key={kpi.key}
                                        className={['overview-kpi-card', kpi.tone ? `tone-${kpi.tone}` : ''].filter(Boolean).join(' ')}
                                    >
                                        <span className='overview-kpi-label'>{kpi.label}</span>
                                        <strong className='overview-kpi-value'>{kpi.value}</strong>
                                        {kpi.detail ? (
                                            <span className='overview-kpi-detail'>{kpi.detail}</span>
                                        ) : null}
                                    </div>
                                ))}
                            </div>
                        )}
                        {children}
                    </>
                )}
            </div>
        </div>
    )
}
