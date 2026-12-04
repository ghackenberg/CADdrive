import * as React from 'react'
import { useState } from 'react'

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { IssueRead, MilestoneRead } from 'productboard-common'

import { OverviewChartStage, OverviewKpiItem } from './OverviewChartStage'
import {
    computeMilestoneRoadmapData,
    MilestoneRoadmapEntry,
    MilestoneRoadmapFilter,
    MilestoneRoadmapStatus
} from '../../functions/overviewCharts'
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
    onSelectMilestone?: (milestone: MilestoneRead) => void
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

export const MilestoneRoadmapChart: React.FC<MilestoneRoadmapChartProps> = ({
    milestones,
    issues,
    toolbarActions = [],
    toolbarLabel = 'Milestone roadmap toolbar',
    actionsMenuOpen = false,
    now,
    onSelectMilestone
}) => {
    const [filter, setFilter] = useState<MilestoneRoadmapFilter>('all')
    const [showNowGuide, setShowNowGuide] = useState(true)
    const [showIssueBars, setShowIssueBars] = useState(true)

    const model = computeMilestoneRoadmapData(milestones, issues, filter, now)
    const { summary } = model

    function handleResetView() {
        setFilter('all')
        setShowNowGuide(true)
        setShowIssueBars(true)
    }

    const kpis: OverviewKpiItem[] = [
        {
            key: 'milestones',
            label: 'Milestones',
            value: summary.totalMilestones,
            detail: `${summary.activeMilestones} active · ${summary.completedMilestones} completed`,
            tone: 'default'
        },
        {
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

    const barData = model.entries.map(entry => ({
        name: entry.label,
        closed: entry.closedCount,
        open: entry.openCount
    }))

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
            emptyState={summary.totalMilestones === 0 ? {
                icon: <MilestoneIcon size={32}/>,
                title: 'No milestones yet',
                description: 'Create a milestone to track deadlines, contained issues, and delivery progress on the roadmap.'
            } : undefined}
        >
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

                {model.entries.length === 0 ? (
                    <div className='overview-empty-card'>
                        <p>No milestones match the selected filter.</p>
                        <ToolbarButton label='Show all milestones' onClick={() => setFilter('all')}/>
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
                            {model.entries.map(entry => (
                                <button
                                    key={entry.milestoneId}
                                    type='button'
                                    className='roadmap-row'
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
                            ))}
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
                                <CartesianGrid strokeDasharray='3 3' vertical={false}/>
                                <XAxis dataKey='name' fontSize={12}/>
                                <YAxis allowDecimals={false} fontSize={12}/>
                                <Tooltip/>
                                <Legend/>
                                <Bar dataKey='closed' name='Closed' stackId='issues' fill='#16a34a' isAnimationActive={false}/>
                                <Bar dataKey='open' name='Open' stackId='issues' fill='#2563eb' isAnimationActive={false}/>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </section>
            )}
        </OverviewChartStage>
    )
}
