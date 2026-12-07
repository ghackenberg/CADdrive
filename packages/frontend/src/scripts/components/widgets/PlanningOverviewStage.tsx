import * as React from 'react'

import { CommentRead, IssueRead, MemberRead, MilestoneRead } from 'productboard-common'

import { BurndownChartCanvas } from './BurndownChart'
import { buildIssuesOverviewKpis, IssuesOverviewContent } from './IssuesOverviewChart'
import { buildRoadmapKpis, MilestoneRoadmapContent } from './MilestoneRoadmapChart'
import { OverviewChartStage, OverviewKpiItem } from './OverviewChartStage'
import { calculateActual } from '../../functions/burndown'
import {
    computeIssuesOverviewData,
    computeMilestoneRoadmapData
} from '../../functions/overviewCharts'
import {
    PlanningScope,
    PlanningStageMode,
    resolveBacklogSummary,
    resolveBurndownMilestone
} from '../../functions/planningView'
import { formatDate } from '../../functions/time'
import { useUsersMap } from '../../hooks/map'
import { BurndownIcon, ChevronLeftIcon, ChevronRightIcon, IssueIcon, MilestoneIcon, WorkloadIcon } from '../icons/EditorIcons'
import { SignatureSidebarTab } from '../layout/SignatureSidebar'
import { ToolbarButton, ToolbarGroup, ToolbarSelect } from '../toolbar/Toolbar'

export interface PlanningOverviewStageProps {
    milestones: MilestoneRead[]
    issues: IssueRead[]
    members: MemberRead[]
    comments?: Record<string, CommentRead[]>
    scope: PlanningScope
    stageMode: PlanningStageMode
    onSelectScope: (scope: PlanningScope) => void
    onStageModeChange: (mode: PlanningStageMode) => void
    onSelectIssue?: (issue: IssueRead) => void
    onEditMilestone?: (milestone: MilestoneRead) => void
    now?: number
}

export const PLANNING_STAGE_TABS: SignatureSidebarTab[] = [
    { id: 'roadmap', label: 'Roadmap', title: 'Timeline & backlog overview', icon: <MilestoneIcon/> },
    { id: 'burndown', label: 'Burndown', title: 'Milestone burndown chart', icon: <BurndownIcon/> },
    { id: 'workload', label: 'Workload', title: 'Issue workload & deadlines', icon: <WorkloadIcon/> }
]

export const PlanningOverviewStage: React.FC<PlanningOverviewStageProps> = ({
    milestones,
    issues,
    members,
    comments,
    scope,
    stageMode,
    onSelectScope,
    onStageModeChange,
    onSelectIssue,
    onEditMilestone,
    now
}) => {

    const activeMilestones = React.useMemo(
        () => milestones.filter(milestone => !milestone.deleted),
        [milestones]
    )
    const activeIssues = React.useMemo(
        () => issues.filter(issue => !issue.deleted),
        [issues]
    )

    const userIds = React.useMemo(() => {
        const ids = new Set<string>()
        for (const member of members) {
            if (!member.deleted) {
                ids.add(member.userId)
            }
        }
        for (const issue of activeIssues) {
            for (const uid of issue.assignedUserIds) {
                ids.add(uid)
            }
        }
        return Array.from(ids)
    }, [members, activeIssues])

    const usersById = useUsersMap(userIds)

    const roadmapModel = computeMilestoneRoadmapData(activeMilestones, activeIssues, 'all', now)
    const backlogSummary = resolveBacklogSummary(activeMilestones, activeIssues)

    const burndownMilestone = resolveBurndownMilestone(scope, activeMilestones, activeIssues, now)
    const burndownIssues = React.useMemo(() => (
        burndownMilestone
            ? activeIssues.filter(issue => issue.milestoneId === burndownMilestone.milestoneId)
            : []
    ), [activeIssues, burndownMilestone])
    const burndownActual = React.useMemo(() => (
        burndownMilestone
            ? calculateActual(burndownMilestone.start, burndownMilestone.end, burndownIssues, comments || {})
            : []
    ), [burndownMilestone, burndownIssues, comments])

    const overviewModel = computeIssuesOverviewData({
        issues: activeIssues,
        milestones: activeMilestones,
        members,
        comments,
        usersById,
        scope: 'all',
        now
    })

    let toolbarControls: React.ReactNode
    let kpis: OverviewKpiItem[] = []
    let emptyState: { icon: React.ReactNode; title: string; description: string } | undefined
    let bodyContent: React.ReactNode = null
    let stageClassName = 'planning_overview_stage'

    if (stageMode === 'roadmap') {
        stageClassName = 'planning_overview_stage milestone_roadmap_chart'
        kpis = buildRoadmapKpis(roadmapModel, backlogSummary)

        const hasAnyPlanningItems = activeMilestones.length > 0 || backlogSummary.totalCount > 0
        if (!hasAnyPlanningItems) {
            emptyState = {
                icon: <MilestoneIcon size={32}/>,
                title: 'No milestones yet',
                description: 'Create a milestone to track deadlines, contained issues, and delivery progress on the roadmap.'
            }
        } else {
            bodyContent = (
                <>
                    {activeMilestones.length === 0 && (
                        <div className='active-milestone-banner'>
                            <span>Create a milestone to organize issues on a timeline.</span>
                        </div>
                    )}
                    <MilestoneRoadmapContent
                        model={roadmapModel}
                        backlog={backlogSummary}
                        showBacklogRow={true}
                        showNowGuide={true}
                        showIssueBars={true}
                        selectedScope={scope}
                        onSelectMilestone={milestone => onSelectScope(milestone.milestoneId)}
                        onSelectBacklog={() => onSelectScope('unscheduled')}
                        onOpenBurndown={milestone => {
                            onSelectScope(milestone.milestoneId)
                            onStageModeChange('burndown')
                        }}
                    />
                </>
            )
        }
    } else if (stageMode === 'burndown') {
        stageClassName = 'planning_overview_stage'
        const burndownMilestones = roadmapModel.entries.map(entry => entry.milestone)
        const burndownIndex = burndownMilestone
            ? burndownMilestones.findIndex(milestone => milestone.milestoneId === burndownMilestone.milestoneId)
            : -1
        const prevBurndownMilestone = burndownIndex > 0 ? burndownMilestones[burndownIndex - 1] : undefined
        const nextBurndownMilestone = burndownIndex >= 0 && burndownIndex < burndownMilestones.length - 1
            ? burndownMilestones[burndownIndex + 1]
            : undefined

        if (burndownMilestone && burndownMilestones.length > 0) {
            toolbarControls = (
                <>
                    <ToolbarSelect
                        value={burndownMilestone.milestoneId}
                        ariaLabel='Select burndown milestone'
                        title='Select milestone for burndown chart'
                        onChange={event => {
                            const nextId = event.currentTarget.value
                            if (nextId) {
                                onSelectScope(nextId)
                            }
                        }}
                    >
                        {burndownMilestones.map(milestone => (
                            <option key={milestone.milestoneId} value={milestone.milestoneId}>
                                {milestone.label}
                            </option>
                        ))}
                    </ToolbarSelect>
                    <ToolbarGroup label='Switch burndown milestone'>
                        <ToolbarButton
                            icon={<ChevronLeftIcon size={16}/>}
                            ariaLabel='Previous milestone'
                            title={prevBurndownMilestone
                                ? `Previous milestone: ${prevBurndownMilestone.label}`
                                : 'No previous milestone'}
                            disabled={!prevBurndownMilestone}
                            onClick={() => {
                                if (prevBurndownMilestone) {
                                    onSelectScope(prevBurndownMilestone.milestoneId)
                                }
                            }}
                        />
                        <ToolbarButton
                            icon={<ChevronRightIcon size={16}/>}
                            ariaLabel='Next milestone'
                            title={nextBurndownMilestone
                                ? `Next milestone: ${nextBurndownMilestone.label}`
                                : 'No next milestone'}
                            disabled={!nextBurndownMilestone}
                            onClick={() => {
                                if (nextBurndownMilestone) {
                                    onSelectScope(nextBurndownMilestone.milestoneId)
                                }
                            }}
                        />
                    </ToolbarGroup>
                </>
            )
        }

        if (!burndownMilestone) {
            emptyState = {
                icon: <MilestoneIcon size={32}/>,
                title: 'No milestone available',
                description: 'Create a milestone to inspect its target and actual issue burndown curve.'
            }
        } else {
            const totalCount = burndownIssues.length
            const closedCount = burndownIssues.filter(issue => issue.state === 'closed').length
            const openCount = totalCount - closedCount
            const progressPct = totalCount > 0 ? Math.round((closedCount / totalCount) * 100) : 0
            kpis = [
                {
                    key: 'milestone',
                    label: 'Milestone',
                    value: burndownMilestone.label,
                    detail: `${formatDate(new Date(burndownMilestone.start))} -> ${formatDate(new Date(burndownMilestone.end))}`,
                    tone: 'info'
                },
                {
                    key: 'issues',
                    label: 'Remaining / Total',
                    value: `${openCount} / ${totalCount}`,
                    detail: `${closedCount} closed`,
                    tone: openCount === 0 && totalCount > 0 ? 'success' : 'default'
                },
                {
                    key: 'progress',
                    label: 'Progress',
                    value: `${progressPct}%`,
                    detail: 'Resolved in milestone',
                    tone: progressPct === 100 && totalCount > 0 ? 'success' : 'default'
                }
            ]
            bodyContent = (
                <section className='overview-card'>
                    <div className='overview-card-header'>
                        <div className='overview-card-title-group'>
                            <h3 className='overview-card-title'>Burndown: {burndownMilestone.label}</h3>
                            <p className='overview-card-subtitle'>
                                {formatDate(new Date(burndownMilestone.start))} {'->'} {formatDate(new Date(burndownMilestone.end))} · {totalCount} total issues
                            </p>
                        </div>
                        {onEditMilestone && (
                            <button
                                type='button'
                                className='roadmap-selection-btn'
                                onClick={() => onEditMilestone(burndownMilestone)}
                            >
                                Edit milestone
                            </button>
                        )}
                    </div>
                    <div className='planning-burndown-box'>
                        <div className='widget burndown_chart'>
                            <BurndownChartCanvas
                                start={burndownMilestone.start}
                                end={burndownMilestone.end}
                                total={totalCount}
                                actual={burndownActual}
                                showTarget={true}
                                showActual={true}
                                showMarkers={true}
                                now={now}
                            />
                        </div>
                    </div>
                </section>
            )
        }
    } else {
        stageClassName = 'planning_overview_stage issues_overview_chart'
        kpis = buildIssuesOverviewKpis(overviewModel)
        if (activeIssues.length === 0) {
            emptyState = {
                icon: <IssueIcon size={32}/>,
                title: 'No issues recorded',
                description: 'Create an issue to analyze open/closed progress, assignees, deadline distribution, and late items.'
            }
        } else {
            bodyContent = (
                <IssuesOverviewContent
                    model={overviewModel}
                    scope='all'
                    showWorkload={true}
                    showLateList={true}
                    onSelectIssue={onSelectIssue}
                />
            )
        }
    }

    return (
        <OverviewChartStage
            className={stageClassName}
            toolbarLabel={toolbarControls ? 'Burndown milestone toolbar' : undefined}
            toolbarControls={toolbarControls}
            kpis={kpis}
            emptyState={emptyState}
        >
            {bodyContent}
        </OverviewChartStage>
    )
}
