import * as React from 'react'
import { useState } from 'react'

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { CommentRead, IssueRead, MemberRead, MilestoneRead } from 'productboard-common'

import { OverviewChartStage, OverviewKpiItem } from './OverviewChartStage'
import { computeIssuesOverviewData, IssuesOverviewModel, IssuesOverviewScope } from '../../functions/overviewCharts'
import { formatDate } from '../../functions/time'
import { useUsersMap } from '../../hooks/map'
import { IssueIcon } from '../icons/EditorIcons'
import { ToolbarButton, ToolbarDropdownItem, ToolbarSelect, ToolbarSeparator } from '../toolbar/Toolbar'

export interface IssuesOverviewChartProps {
    issues: IssueRead[]
    milestones: MilestoneRead[]
    members: MemberRead[]
    comments?: Record<string, CommentRead[]>
    toolbarActions?: ToolbarDropdownItem[]
    toolbarLabel?: string
    actionsMenuOpen?: boolean
    now?: number
    scope?: IssuesOverviewScope
    onScopeChange?: (scope: IssuesOverviewScope) => void
    onSelectIssue?: (issue: IssueRead) => void
}

export interface IssuesOverviewContentProps {
    model: IssuesOverviewModel
    scope: IssuesOverviewScope
    showWorkload: boolean
    showLateList: boolean
    onSelectIssue?: (issue: IssueRead) => void
}

function pct(part: number, total: number): number {
    if (total <= 0) {
        return 0
    }
    return Math.round((part / total) * 100)
}

export function buildIssuesOverviewKpis(model: IssuesOverviewModel): OverviewKpiItem[] {
    const { activeMilestone, activeMilestoneSummary } = model
    const activeLateTotal = activeMilestoneSummary.lateOpenCount + activeMilestoneSummary.lateClosedCount
    const overdueBucket = model.deadlineBuckets.find(bucket => bucket.key === 'overdue')
    const dueSoonBucket = model.deadlineBuckets.find(bucket => bucket.key === 'due_soon')
    const pastDueOpen = overdueBucket ? overdueBucket.open : 0
    const dueSoonOpen = dueSoonBucket ? dueSoonBucket.open : 0

    return [
        {
            key: 'status',
            label: 'Closed / Open',
            value: `${model.closedCount} / ${model.openCount}`,
            detail: `${model.completionPct}% resolved (${model.totalIssues} in scope)`,
            tone: model.completionPct === 100 && model.totalIssues > 0 ? 'success' : 'info'
        },
        {
            key: 'assigned',
            label: 'Assigned',
            value: `${model.assignedCount} / ${model.totalIssues}`,
            detail: `${model.unassignedCount} unassigned`,
            tone: model.unassignedCount > 0 ? 'warning' : 'success'
        },
        {
            key: 'deadlines',
            label: 'Past due (open)',
            value: pastDueOpen,
            detail: `${dueSoonOpen} open due within 7 days`,
            tone: pastDueOpen > 0 ? 'danger' : (dueSoonOpen > 0 ? 'warning' : 'success')
        },
        {
            key: 'active-late',
            label: 'Active milestone late',
            value: activeMilestone ? activeLateTotal : 0,
            detail: activeMilestone
                ? `${activeMilestone.label}: ${activeMilestoneSummary.lateOpenCount} overdue · ${activeMilestoneSummary.lateClosedCount} closed late`
                : 'No active milestone',
            tone: activeMilestoneSummary.lateOpenCount > 0
                ? 'danger'
                : (activeMilestoneSummary.lateClosedCount > 0 ? 'warning' : 'success')
        }
    ]
}

export const IssuesOverviewContent: React.FC<IssuesOverviewContentProps> = ({
    model,
    scope,
    showWorkload,
    showLateList,
    onSelectIssue
}) => {
    const { activeMilestone, activeMilestoneSummary } = model

    const closedPct = pct(model.closedCount, model.totalIssues)
    const openPct = Math.max(0, 100 - closedPct)
    const assignedPct = pct(model.assignedCount, model.totalIssues)
    const unassignedPct = Math.max(0, 100 - assignedPct)

    const displayedLateIssues = scope === 'all'
        ? activeMilestoneSummary.lateIssues
        : model.scopedLateIssues

    const latePanelTitle = scope === 'all'
        ? 'Active Milestone Late Issues'
        : `Late Issues (${model.scopeLabel})`

    return (
        <>
            <div className='overview-charts-row'>
                <section className='overview-card'>
                    <div className='overview-card-header'>
                        <div className='overview-card-title-group'>
                            <h3 className='overview-card-title'>Status & Assignment</h3>
                            <p className='overview-card-subtitle'>
                                Scope: {model.scopeLabel} ({model.totalIssues} issues)
                            </p>
                        </div>
                    </div>

                    <div className='issues-breakdown-list'>
                        <div className='issues-breakdown-row'>
                            <div className='issues-breakdown-header'>
                                <span>Closed vs. Open</span>
                                <strong>{model.closedCount} closed · {model.openCount} open</strong>
                            </div>
                            <div className='issues-progress-track'>
                                <div className='issues-progress-seg seg-closed' style={{ width: `${closedPct}%` }}/>
                                <div className='issues-progress-seg seg-open' style={{ width: `${openPct}%` }}/>
                            </div>
                        </div>

                        <div className='issues-breakdown-row'>
                            <div className='issues-breakdown-header'>
                                <span>Assigned vs. Unassigned</span>
                                <strong>{model.assignedCount} assigned · {model.unassignedCount} unassigned</strong>
                            </div>
                            <div className='issues-progress-track'>
                                <div className='issues-progress-seg seg-open' style={{ width: `${assignedPct}%` }}/>
                                <div className='issues-progress-seg seg-unassigned' style={{ width: `${unassignedPct}%` }}/>
                            </div>
                        </div>
                    </div>

                    <div className='issues-matrix-grid'>
                        <div className='issues-matrix-cell'>
                            <span>Open · Assigned</span>
                            <strong>{model.matrix.openAssigned}</strong>
                        </div>
                        <div className='issues-matrix-cell'>
                            <span>Open · Unassigned</span>
                            <strong>{model.matrix.openUnassigned}</strong>
                        </div>
                        <div className='issues-matrix-cell'>
                            <span>Closed · Assigned</span>
                            <strong>{model.matrix.closedAssigned}</strong>
                        </div>
                        <div className='issues-matrix-cell'>
                            <span>Closed · Unassigned</span>
                            <strong>{model.matrix.closedUnassigned}</strong>
                        </div>
                    </div>
                </section>

                <section className='overview-card'>
                    <div className='overview-card-header'>
                        <div className='overview-card-title-group'>
                            <h3 className='overview-card-title'>Deadline Distribution</h3>
                            <p className='overview-card-subtitle'>
                                Issues grouped by milestone deadline window
                            </p>
                        </div>
                    </div>
                    <div className='overview-recharts-box'>
                        <ResponsiveContainer width='100%' height='100%'>
                            <BarChart data={model.deadlineBuckets} margin={{ top: 12, right: 12, bottom: 12, left: 0 }}>
                                <CartesianGrid strokeDasharray='3 3' vertical={false} stroke='var(--border-default)'/>
                                <XAxis dataKey='label' fontSize={12} stroke='var(--ink-secondary)' tick={{ fill: 'var(--ink-secondary)' }}/>
                                <YAxis allowDecimals={false} fontSize={12} stroke='var(--ink-secondary)' tick={{ fill: 'var(--ink-secondary)' }}/>
                                <Tooltip contentStyle={{ backgroundColor: 'var(--surface-card)', borderColor: 'var(--border-control)', borderRadius: 'var(--radius-sm)', color: 'var(--ink-primary)' }} labelStyle={{ color: 'var(--ink-strong)' }} itemStyle={{ color: 'var(--ink-primary)' }} cursor={{ fill: 'var(--surface-tint-hover)' }}/>
                                <Legend wrapperStyle={{ color: 'var(--ink-primary)' }}/>
                                <Bar dataKey='closed' name='Closed' stackId='deadline' fill='var(--accent-primary)' isAnimationActive={false}/>
                                <Bar dataKey='open' name='Open' stackId='deadline' fill='var(--accent-focus)' isAnimationActive={false}/>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <div className='overview-legend'>
                        {model.deadlineBuckets.map(bucket => (
                            <span key={bucket.key} className='overview-legend-item'>
                                <strong>{bucket.label}:</strong> {bucket.open} open · {bucket.closed} closed
                            </span>
                        ))}
                    </div>
                </section>
            </div>

            {showWorkload && (
                <section className='overview-card'>
                    <div className='overview-card-header'>
                        <div className='overview-card-title-group'>
                            <h3 className='overview-card-title'>Assignee Workload</h3>
                            <p className='overview-card-subtitle'>
                                Open and closed issues per assigned member
                            </p>
                        </div>
                    </div>
                    {model.assigneeWorkload.length === 0 ? (
                        <p className='overview-card-subtitle'>
                            No assigned issues found in this scope.
                        </p>
                    ) : (
                        <div className='overview-recharts-box'>
                            <ResponsiveContainer width='100%' height='100%'>
                                <BarChart data={model.assigneeWorkload} margin={{ top: 12, right: 16, bottom: 12, left: 0 }}>
                                    <CartesianGrid strokeDasharray='3 3' vertical={false} stroke='var(--border-default)'/>
                                    <XAxis dataKey='label' fontSize={12} stroke='var(--ink-secondary)' tick={{ fill: 'var(--ink-secondary)' }}/>
                                    <YAxis allowDecimals={false} fontSize={12} stroke='var(--ink-secondary)' tick={{ fill: 'var(--ink-secondary)' }}/>
                                    <Tooltip contentStyle={{ backgroundColor: 'var(--surface-card)', borderColor: 'var(--border-control)', borderRadius: 'var(--radius-sm)', color: 'var(--ink-primary)' }} labelStyle={{ color: 'var(--ink-strong)' }} itemStyle={{ color: 'var(--ink-primary)' }} cursor={{ fill: 'var(--surface-tint-hover)' }}/>
                                    <Legend wrapperStyle={{ color: 'var(--ink-primary)' }}/>
                                    <Bar dataKey='closed' name='Closed' stackId='assignee' fill='var(--accent-primary)' isAnimationActive={false}/>
                                    <Bar dataKey='open' name='Open' stackId='assignee' fill='var(--accent-focus)' isAnimationActive={false}/>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                </section>
            )}

            {showLateList && (
                <section className='overview-card'>
                    <div className='overview-card-header'>
                        <div className='overview-card-title-group'>
                            <h3 className='overview-card-title'>{latePanelTitle}</h3>
                            <p className='overview-card-subtitle'>
                                Overdue open issues and issues closed after milestone deadline
                            </p>
                        </div>
                    </div>

                    {activeMilestone ? (
                        <div className='active-milestone-banner'>
                            <span>
                                Active milestone: <strong>{activeMilestone.label}</strong> (due {formatDate(new Date(Math.max(activeMilestone.start, activeMilestone.end)))})
                            </span>
                            <span>
                                {activeMilestoneSummary.closedCount}/{activeMilestoneSummary.totalCount} closed ({activeMilestoneSummary.progressPct}%) · {activeMilestoneSummary.lateOpenCount} overdue · {activeMilestoneSummary.lateClosedCount} closed late
                            </span>
                        </div>
                    ) : null}

                    {displayedLateIssues.length === 0 ? (
                        <p className='overview-card-subtitle'>
                            No late or overdue issues in this view.
                        </p>
                    ) : (
                        <div className='late-issues-list'>
                            {displayedLateIssues.map(entry => (
                                <button
                                    key={entry.issueId}
                                    type='button'
                                    className={`late-issue-item ${entry.kind === 'closed_late' ? 'is-closed-late' : ''}`}
                                    onClick={() => onSelectIssue?.(entry.issue)}
                                >
                                    <div className='late-issue-main'>
                                        <span className='late-issue-num'>#{entry.number}</span>
                                        <strong className='late-issue-title'>{entry.label}</strong>
                                    </div>
                                    <div className='late-issue-meta'>
                                        <span>{entry.milestoneLabel}</span>
                                        <span>Due {formatDate(new Date(entry.deadline))}</span>
                                        <span className={`overview-status-pill ${entry.kind === 'open_overdue' ? 'status-overdue' : 'status-upcoming'}`}>
                                            {entry.kind === 'open_overdue'
                                                ? `${entry.lateDays}d overdue`
                                                : `Closed ${entry.lateDays}d late`}
                                        </span>
                                    </div>
                                </button>
                            ))}
                        </div>
                    )}
                </section>
            )}
        </>
    )
}

export const IssuesOverviewChart: React.FC<IssuesOverviewChartProps> = ({
    issues,
    milestones,
    members,
    comments,
    toolbarActions = [],
    toolbarLabel = 'Issues overview toolbar',
    actionsMenuOpen = false,
    now,
    scope: controlledScope,
    onScopeChange,
    onSelectIssue
}) => {
    const [internalScope, setInternalScope] = useState<IssuesOverviewScope>('all')
    const [showWorkload, setShowWorkload] = useState(true)
    const [showLateList, setShowLateList] = useState(true)

    const scope = controlledScope !== undefined ? controlledScope : internalScope
    const updateScope = (nextScope: IssuesOverviewScope) => {
        if (controlledScope === undefined) {
            setInternalScope(nextScope)
        }
        onScopeChange?.(nextScope)
    }

    const userIds = React.useMemo(() => {
        const ids = new Set<string>()
        for (const member of members) {
            if (!member.deleted) {
                ids.add(member.userId)
            }
        }
        for (const issue of issues) {
            if (!issue.deleted) {
                for (const uid of issue.assignedUserIds) {
                    ids.add(uid)
                }
            }
        }
        return Array.from(ids)
    }, [members, issues])

    const usersById = useUsersMap(userIds)

    const model = computeIssuesOverviewData({
        issues,
        milestones,
        members,
        comments,
        usersById,
        scope,
        now
    })

    const { activeMilestone } = model
    const activeMilestones = milestones.filter(m => !m.deleted)

    function handleResetView() {
        updateScope('all')
        setShowWorkload(true)
        setShowLateList(true)
    }

    const kpis = buildIssuesOverviewKpis(model)

    const toolbarControls = (
        <>
            <ToolbarSelect
                value={scope}
                ariaLabel='Select issue overview scope'
                title='Filter issue statistics by milestone scope'
                onChange={event => updateScope(event.currentTarget.value)}
            >
                <option value='all'>All issues</option>
                {activeMilestone && (
                    <option value='active'>Active: {activeMilestone.label}</option>
                )}
                <option value='unscheduled'>Unscheduled</option>
                {activeMilestones.map(milestone => (
                    <option key={milestone.milestoneId} value={milestone.milestoneId}>
                        {milestone.label}
                    </option>
                ))}
            </ToolbarSelect>
            <ToolbarSeparator/>
            <ToolbarButton
                label='Active Milestone'
                active={scope === 'active'}
                pressed={scope === 'active'}
                disabled={!activeMilestone}
                title={activeMilestone
                    ? `Focus on active milestone "${activeMilestone.label}"`
                    : 'No milestone available'}
                onClick={() => updateScope(scope === 'active' ? 'all' : 'active')}
            />
            <ToolbarButton
                label='Workload'
                active={showWorkload}
                pressed={showWorkload}
                title={showWorkload ? 'Hide assignee workload chart' : 'Show assignee workload chart'}
                onClick={() => setShowWorkload(prev => !prev)}
            />
            <ToolbarButton
                label='Late Issues'
                active={showLateList}
                pressed={showLateList}
                title={showLateList ? 'Hide late issues panel' : 'Show late issues panel'}
                onClick={() => setShowLateList(prev => !prev)}
            />
        </>
    )

    return (
        <OverviewChartStage
            className='issues_overview_chart'
            toolbarLabel={toolbarLabel}
            toolbarControls={toolbarControls}
            toolbarActions={toolbarActions}
            actionsMenuOpen={actionsMenuOpen}
            resetLabel='Reset overview'
            onResetView={handleResetView}
            kpis={kpis}
            emptyState={issues.filter(i => !i.deleted).length === 0 ? {
                icon: <IssueIcon size={32}/>,
                title: 'No issues recorded',
                description: 'Create an issue to analyze open/closed progress, assignees, deadline distribution, and late items.'
            } : undefined}
        >
            <IssuesOverviewContent
                model={model}
                scope={scope}
                showWorkload={showWorkload}
                showLateList={showLateList}
                onSelectIssue={onSelectIssue}
            />
        </OverviewChartStage>
    )
}
