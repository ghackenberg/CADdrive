import * as React from 'react'
import { useState } from 'react'

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { IssueRead, MilestoneRead } from 'productboard-common'

import { OverviewChartStage, OverviewKpiItem } from './OverviewChartStage'
import {
    computeMilestoneRoadmapData,
    MilestoneRoadmapEntry,
    MilestoneRoadmapFilter,
    MilestoneRoadmapModel,
    MilestoneRoadmapStatus
} from '../../functions/overviewCharts'
import { BacklogSummary, PlanningScope, resolveBacklogSummary } from '../../functions/planningView'
import { formatDate } from '../../functions/time'
import { MilestoneIcon } from '../icons/EditorIcons'
import { ToolbarButton, ToolbarDropdownItem, ToolbarGroup, ToolbarSeparator } from '../toolbar/Toolbar'

export interface MilestoneRoadmapChartProps {
    milestones: MilestoneRead[]
    issues?: IssueRead[]
    toolbarActions?: ToolbarDropdownItem[]
    toolbarLabel?: string
    actionsMenuOpen?: boolean
    now?: number
    selectedScope?: PlanningScope
    onSelectMilestone?: (milestone: MilestoneRead) => void
    onSelectBacklog?: () => void
    onOpenBurndown?: (milestone: MilestoneRead) => void
}

export interface MilestoneRoadmapContentProps {
    model: MilestoneRoadmapModel
    backlog: BacklogSummary
    showBacklogRow: boolean
    showNowGuide: boolean
    showIssueBars: boolean
    selectedScope?: PlanningScope
    onResetFilter?: () => void
    onSelectMilestone?: (milestone: MilestoneRead) => void
    onSelectBacklog?: () => void
    onOpenBurndown?: (milestone: MilestoneRead) => void
}

const STATUS_LABELS: Record<MilestoneRoadmapStatus, string> = {
    active: 'Active',
    upcoming: 'Upcoming',
    overdue: 'Overdue',
    completed: 'Completed'
}

function formatDeadlineHint(entry: MilestoneRoadmapEntry): string {
    if (entry.status === 'completed') {
        return 'All issues done'
    }
    if (entry.daysRemaining < 0) {
        const days = Math.abs(entry.daysRemaining)
        return `${days}d overdue`
    }
    if (entry.daysRemaining === 0) {
        return 'Due today'
    }
    return `${entry.daysRemaining}d left`
}

export function buildRoadmapKpis(
    model: MilestoneRoadmapModel,
    backlog?: BacklogSummary
): OverviewKpiItem[] {
    const { summary } = model
    const kpis: OverviewKpiItem[] = [
        {
            key: 'milestones',
            label: 'Milestones',
            value: summary.totalMilestones,
            detail: `${summary.activeMilestones} active · ${summary.completedMilestones} completed`,
            tone: 'default'
        },
        backlog && backlog.totalCount > 0 ? {
            key: 'backlog',
            label: 'Backlog',
            value: backlog.totalCount,
            detail: `${backlog.openCount} open · ${backlog.closedCount} closed (unscheduled)`,
            tone: backlog.openCount > 0 ? 'warning' : 'default'
        } : {
            key: 'issues',
            label: 'Issues',
            value: summary.totalIssues,
            detail: `${summary.closedIssues} closed · ${summary.openIssues} open`,
            tone: 'info'
        },
        {
            key: 'progress',
            label: 'Overall progress',
            value: `${summary.overallProgressPct}%`,
            detail: summary.totalIssues > 0
                ? `${summary.closedIssues} of ${summary.totalIssues} resolved`
                : 'No issues linked yet',
            tone: summary.overallProgressPct === 100 && summary.totalIssues > 0 ? 'success' : 'default'
        },
        {
            key: 'deadlines',
            label: summary.overdueMilestones > 0 ? 'Overdue' : 'Next deadline',
            value: summary.overdueMilestones > 0
                ? `${summary.overdueMilestones}`
                : (summary.nextDeadlineEnd ? formatDate(new Date(summary.nextDeadlineEnd)) : 'On track'),
            detail: summary.overdueMilestones > 0
                ? 'Past deadline with open issues'
                : (summary.nextDeadlineEnd ? 'Nearest open milestone due date' : 'No overdue milestones'),
            tone: summary.overdueMilestones > 0 ? 'danger' : 'success'
        }
    ]
    return kpis
}

export const MilestoneRoadmapContent: React.FC<MilestoneRoadmapContentProps> = ({
    model,
    backlog,
    showBacklogRow,
    showNowGuide,
    showIssueBars,
    selectedScope,
    onResetFilter,
    onSelectMilestone,
    onSelectBacklog,
    onOpenBurndown
}) => {
    const selectedEntry = selectedScope && selectedScope !== 'all' && selectedScope !== 'unscheduled'
        ? model.entries.find(entry => entry.milestoneId === selectedScope)
        : undefined

    const barData = model.entries.map(entry => ({
        name: entry.label,
        closed: entry.closedCount,
        open: entry.openCount
    }))

    return (
        <>
            <section className='overview-card'>
                <div className='overview-card-header'>
                    <div className='overview-card-title-group'>
                        <h3 className='overview-card-title'>Milestone Roadmap</h3>
                        <p className='overview-card-subtitle'>
                            Schedule spans, deadlines, issue counts, and completion progress
                        </p>
                    </div>
                    <div className='overview-legend'>
                        <span className='overview-legend-item'>
                            <span className='overview-legend-swatch is-closed'/>
                            Closed
                        </span>
                        <span className='overview-legend-item'>
                            <span className='overview-legend-swatch is-open'/>
                            Open
                        </span>
                        <span className='overview-legend-item'>
                            <span className='overview-legend-swatch is-overdue'/>
                            Overdue
                        </span>
                    </div>
                </div>

                {selectedEntry && onOpenBurndown && (
                    <div className='roadmap-selection-bar'>
                        <span className='roadmap-selection-label'>
                            Selected: <strong>{selectedEntry.label}</strong>
                        </span>
                        <button
                            type='button'
                            className='roadmap-selection-btn'
                            onClick={() => onOpenBurndown(selectedEntry.milestone)}
                        >
                            Open Burndown
                        </button>
                    </div>
                )}

                {model.entries.length === 0 && !showBacklogRow ? (
                    <div className='overview-empty-card'>
                        <p>No milestones match the selected filter.</p>
                        {onResetFilter ? (
                            <ToolbarButton label='Show all milestones' onClick={onResetFilter}/>
                        ) : null}
                    </div>
                ) : (
                    <div className='roadmap-timeline'>
                        <div className='roadmap-axis'>
                            <span>Milestone</span>
                            <div className='roadmap-axis-scale'>
                                {model.ticks.map(tick => (
                                    <span
                                        key={tick.time}
                                        className='roadmap-axis-tick'
                                        style={{ left: `${tick.pct}%` }}
                                    >
                                        {tick.label}
                                    </span>
                                ))}
                            </div>
                            <span className='roadmap-row-stats'>Progress & Issues</span>
                        </div>
                        <div className='roadmap-rows'>
                            {model.entries.map(entry => {
                                const isSelected = selectedScope === entry.milestoneId
                                return (
                                    <button
                                        key={entry.milestoneId}
                                        type='button'
                                        aria-pressed={selectedScope !== undefined ? isSelected : undefined}
                                        className={['roadmap-row', isSelected ? 'is-selected' : ''].filter(Boolean).join(' ')}
                                        title={`${entry.label}: ${entry.closedCount} closed, ${entry.openCount} open (${entry.progressPct}%)`}
                                        onClick={() => onSelectMilestone?.(entry.milestone)}
                                    >
                                        <div className='roadmap-row-meta'>
                                            <div className='roadmap-row-title-line'>
                                                <strong className='roadmap-row-label'>{entry.label}</strong>
                                                <span className={`overview-status-pill status-${entry.status}`}>
                                                    {STATUS_LABELS[entry.status]}
                                                </span>
                                            </div>
                                            <div className='roadmap-row-dates'>
                                                {formatDate(new Date(entry.start))} {'->'} {formatDate(new Date(entry.end))} · {formatDeadlineHint(entry)}
                                            </div>
                                        </div>
                                        <div className='roadmap-track'>
                                            {showNowGuide && model.nowPct !== null && (
                                                <div
                                                    className='roadmap-now-line'
                                                    style={{ left: `${model.nowPct}%` }}
                                                    title='Today'
                                                />
                                            )}
                                            <div
                                                className={`roadmap-bar status-${entry.status}`}
                                                style={{ left: `${entry.startPct}%`, width: `${entry.widthPct}%` }}
                                            >
                                                <div
                                                    className='roadmap-bar-fill'
                                                    style={{ width: `${entry.progressPct}%` }}
                                                />
                                            </div>
                                        </div>
                                        <div className='roadmap-row-stats'>
                                            <strong className='roadmap-row-pct'>{entry.progressPct}%</strong>
                                            <span className='roadmap-row-counts'>
                                                {entry.closedCount}/{entry.totalCount} done · {entry.openCount} open
                                            </span>
                                        </div>
                                    </button>
                                )
                            })}
                            {showBacklogRow && (() => {
                                const isBacklogSelected = selectedScope === 'unscheduled'
                                const backlogPct = backlog.totalCount > 0
                                    ? Math.round((backlog.closedCount / backlog.totalCount) * 100)
                                    : 0
                                return (
                                    <button
                                        key='backlog-unscheduled'
                                        type='button'
                                        aria-pressed={selectedScope !== undefined ? isBacklogSelected : undefined}
                                        className={['roadmap-row', 'is-backlog', isBacklogSelected ? 'is-selected' : ''].filter(Boolean).join(' ')}
                                        title={`Backlog (Unscheduled): ${backlog.closedCount} closed, ${backlog.openCount} open`}
                                        onClick={() => onSelectBacklog?.()}
                                    >
                                        <div className='roadmap-row-meta'>
                                            <div className='roadmap-row-title-line'>
                                                <strong className='roadmap-row-label'>Backlog (Unscheduled)</strong>
                                                <span className='overview-status-pill status-upcoming'>
                                                    Unscheduled
                                                </span>
                                            </div>
                                            <div className='roadmap-row-dates'>
                                                No target milestone assigned
                                            </div>
                                        </div>
                                        <div className='roadmap-track is-backlog'>
                                            <div className='roadmap-bar status-upcoming is-backlog-bar'>
                                                <div
                                                    className='roadmap-bar-fill'
                                                    style={{ width: `${backlogPct}%` }}
                                                />
                                            </div>
                                        </div>
                                        <div className='roadmap-row-stats'>
                                            <strong className='roadmap-row-pct'>{backlogPct}%</strong>
                                            <span className='roadmap-row-counts'>
                                                {backlog.closedCount}/{backlog.totalCount} done · {backlog.openCount} open
                                            </span>
                                        </div>
                                    </button>
                                )
                            })()}
                        </div>
                    </div>
                )}
            </section>

            {showIssueBars && barData.length > 0 && (
                <section className='overview-card'>
                    <div className='overview-card-header'>
                        <div className='overview-card-title-group'>
                            <h3 className='overview-card-title'>Issues per Milestone</h3>
                            <p className='overview-card-subtitle'>
                                Closed vs. open issues across visible milestones
                            </p>
                        </div>
                    </div>
                    <div className='overview-recharts-box'>
                        <ResponsiveContainer width='100%' height='100%'>
                            <BarChart data={barData} margin={{ top: 12, right: 16, bottom: 16, left: 0 }}>
                                <CartesianGrid strokeDasharray='3 3' vertical={false} stroke='var(--border-default)'/>
                                <XAxis dataKey='name' fontSize={12} stroke='var(--ink-secondary)' tick={{ fill: 'var(--ink-secondary)' }}/>
                                <YAxis allowDecimals={false} fontSize={12} stroke='var(--ink-secondary)' tick={{ fill: 'var(--ink-secondary)' }}/>
                                <Tooltip contentStyle={{ backgroundColor: 'var(--surface-card)', borderColor: 'var(--border-control)', borderRadius: 'var(--radius-sm)', color: 'var(--ink-primary)' }} labelStyle={{ color: 'var(--ink-strong)' }} itemStyle={{ color: 'var(--ink-primary)' }} cursor={{ fill: 'var(--surface-tint-hover)' }}/>
                                <Legend wrapperStyle={{ color: 'var(--ink-primary)' }}/>
                                <Bar dataKey='closed' name='Closed' stackId='issues' fill='var(--accent-primary)' isAnimationActive={false}/>
                                <Bar dataKey='open' name='Open' stackId='issues' fill='var(--accent-focus)' isAnimationActive={false}/>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </section>
            )}
        </>
    )
}

export const MilestoneRoadmapChart: React.FC<MilestoneRoadmapChartProps> = ({
    milestones,
    issues,
    toolbarActions = [],
    toolbarLabel = 'Milestone roadmap toolbar',
    actionsMenuOpen = false,
    now,
    selectedScope,
    onSelectMilestone,
    onSelectBacklog,
    onOpenBurndown
}) => {
    const [filter, setFilter] = useState<MilestoneRoadmapFilter>('all')
    const [showNowGuide, setShowNowGuide] = useState(true)
    const [showIssueBars, setShowIssueBars] = useState(true)

    const model = computeMilestoneRoadmapData(milestones, issues, filter, now)
    const backlog = resolveBacklogSummary(milestones, issues || [])
    const showBacklogRow = Boolean(issues && (backlog.totalCount > 0 || onSelectBacklog))

    function handleResetView() {
        setFilter('all')
        setShowNowGuide(true)
        setShowIssueBars(true)
    }

    const kpis = buildRoadmapKpis(model, backlog)

    const toolbarControls = (
        <>
            <ToolbarGroup label='Milestone filter'>
                <ToolbarButton
                    label='All'
                    active={filter === 'all'}
                    pressed={filter === 'all'}
                    title='Show all milestones'
                    onClick={() => setFilter('all')}
                />
                <ToolbarButton
                    label='Active'
                    active={filter === 'active'}
                    pressed={filter === 'active'}
                    title='Show active, upcoming and overdue milestones'
                    onClick={() => setFilter('active')}
                />
                <ToolbarButton
                    label='Completed'
                    active={filter === 'completed'}
                    pressed={filter === 'completed'}
                    title='Show completed milestones'
                    onClick={() => setFilter('completed')}
                />
            </ToolbarGroup>
            <ToolbarSeparator/>
            <ToolbarButton
                label='Today'
                active={showNowGuide}
                pressed={showNowGuide}
                title={showNowGuide ? 'Hide today reference line' : 'Show today reference line'}
                onClick={() => setShowNowGuide(prev => !prev)}
            />
            <ToolbarButton
                label='Issue Bars'
                active={showIssueBars}
                pressed={showIssueBars}
                title={showIssueBars ? 'Hide issue distribution chart' : 'Show issue distribution chart'}
                onClick={() => setShowIssueBars(prev => !prev)}
            />
        </>
    )

    return (
        <OverviewChartStage
            className='milestone_roadmap_chart'
            toolbarLabel={toolbarLabel}
            toolbarControls={toolbarControls}
            toolbarActions={toolbarActions}
            actionsMenuOpen={actionsMenuOpen}
            resetLabel='Reset roadmap view'
            onResetView={handleResetView}
            kpis={kpis}
            emptyState={model.summary.totalMilestones === 0 && !showBacklogRow ? {
                icon: <MilestoneIcon size={32}/>,
                title: 'No milestones yet',
                description: 'Create a milestone to track deadlines, contained issues, and delivery progress on the roadmap.'
            } : undefined}
        >
            <MilestoneRoadmapContent
                model={model}
                backlog={backlog}
                showBacklogRow={showBacklogRow}
                showNowGuide={showNowGuide}
                showIssueBars={showIssueBars}
                selectedScope={selectedScope}
                onResetFilter={() => setFilter('all')}
                onSelectMilestone={onSelectMilestone}
                onSelectBacklog={onSelectBacklog}
                onOpenBurndown={onOpenBurndown}
            />
        </OverviewChartStage>
    )
}
