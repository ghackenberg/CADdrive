import * as React from 'react'
import { useState } from 'react'

import { CommentRead, IssueRead, MemberRead, MilestoneRead } from 'productboard-common'

import { BurndownChartCanvas } from './BurndownChart'
import { buildIssuesOverviewKpis, IssuesOverviewContent } from './IssuesOverviewChart'
import { buildRoadmapKpis, MilestoneRoadmapContent } from './MilestoneRoadmapChart'
import { OverviewChartStage, OverviewKpiItem } from './OverviewChartStage'
import { calculateActual } from '../../functions/burndown'
import {
    computeIssuesOverviewData,
    computeMilestoneRoadmapData,
    MilestoneRoadmapFilter
} from '../../functions/overviewCharts'
import {
    PlanningScope,
    PlanningStageMode,
    resolveBacklogSummary,
    resolveBurndownMilestone
} from '../../functions/planningView'
import { formatDate } from '../../functions/time'
import { useUsersMap } from '../../hooks/map'
import { IssueIcon, MilestoneIcon } from '../icons/EditorIcons'
import { SignatureTabs, SignatureTabItem } from '../tabs/SignatureTabs'
import { ToolbarButton, ToolbarDropdownItem, ToolbarGroup, ToolbarSelect, ToolbarSeparator } from '../toolbar/Toolbar'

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
    toolbarActions?: ToolbarDropdownItem[]
    actionsMenuOpen?: boolean
    now?: number
}

const STAGE_TAB_ITEMS: SignatureTabItem[] = [
    { id: 'roadmap', label: 'Roadmap', title: 'Timeline & backlog overview' },
    { id: 'burndown', label: 'Burndown', title: 'Milestone burndown chart' },
    { id: 'workload', label: 'Workload', title: 'Issue workload & deadlines' }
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
    toolbarActions = [],
    actionsMenuOpen = false,
    now
}) => {
    const [roadmapFilter, setRoadmapFilter] = useState<MilestoneRoadmapFilter>('all')
    const [showNowGuide, setShowNowGuide] = useState(true)
    const [showIssueBars, setShowIssueBars] = useState(true)

    const [showTarget, setShowTarget] = useState(true)
    const [showActual, setShowActual] = useState(true)
    const [showMarkers, setShowMarkers] = useState(true)

    const [showWorkload, setShowWorkload] = useState(true)
    const [showLateList, setShowLateList] = useState(true)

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

    const roadmapModel = computeMilestoneRoadmapData(activeMilestones, activeIssues, roadmapFilter, now)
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
        scope,
        now
    })

    function handleResetView() {
        if (stageMode === 'roadmap') {
            setRoadmapFilter('all')
            setShowNowGuide(true)
            setShowIssueBars(true)
        } else if (stageMode === 'burndown') {
            setShowTarget(true)
            setShowActual(true)
            setShowMarkers(true)
        } else {
            onSelectScope('all')
            setShowWorkload(true)
            setShowLateList(true)
        }
    }

    const stageSwitcher = (
        <div className='planning-stage-tabs'>
            <SignatureTabs
                items={STAGE_TAB_ITEMS}
                activeId={stageMode}
                onChange={id => onStageModeChange(id as PlanningStageMode)}
                ariaLabel='Planning stage mode'
                mode='filter'
                variant='segmented'
                size='sm'
                overflow='stretch'
            />
        </div>
    )

    let contextControls: React.ReactNode = null
    let kpis: OverviewKpiItem[] = []
    let emptyState: { icon: React.ReactNode; title: string; description: string } | undefined
    let bodyContent: React.ReactNode = null
    let stageClassName = 'planning_overview_stage'

    if (stageMode === 'roadmap') {
        stageClassName = 'planning_overview_stage milestone_roadmap_chart'
        contextControls = (
            <>
                <ToolbarGroup label='Milestone filter'>
                    <ToolbarButton
                        label='All'
                        active={roadmapFilter === 'all'}
                        pressed={roadmapFilter === 'all'}
                        title='Show all milestones'
                        onClick={() => setRoadmapFilter('all')}
                    />
                    <ToolbarButton
                        label='Active'
                        active={roadmapFilter === 'active'}
                        pressed={roadmapFilter === 'active'}
                        title='Show active, upcoming and overdue milestones'
                        onClick={() => setRoadmapFilter('active')}
                    />
                    <ToolbarButton
                        label='Completed'
                        active={roadmapFilter === 'completed'}
                        pressed={roadmapFilter === 'completed'}
                        title='Show completed milestones'
                        onClick={() => setRoadmapFilter('completed')}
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
                        showNowGuide={showNowGuide}
                        showIssueBars={showIssueBars}
                        selectedScope={scope}
                        onResetFilter={() => setRoadmapFilter('all')}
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
        contextControls = (
            <>
                {activeMilestones.length > 0 && (
                    <ToolbarSelect
                        value={burndownMilestone ? burndownMilestone.milestoneId : ''}
                        ariaLabel='Select burndown milestone'
                        title='Select milestone for burndown chart'
                        onChange={event => {
                            const nextId = event.currentTarget.value
                            if (nextId) {
                                onSelectScope(nextId)
                            }
                        }}
                    >
                        {activeMilestones.map(milestone => (
                            <option key={milestone.milestoneId} value={milestone.milestoneId}>
                                {milestone.label}
                            </option>
                        ))}
                    </ToolbarSelect>
                )}
                <ToolbarButton
                    label='Target'
                    active={showTarget}
                    pressed={showTarget}
                    title={showTarget ? 'Hide target burndown line' : 'Show target burndown line'}
                    onClick={() => setShowTarget(prev => !prev)}
                />
                <ToolbarButton
                    label='Actual'
                    active={showActual}
                    pressed={showActual}
                    title={showActual ? 'Hide actual burndown line' : 'Show actual burndown line'}
                    onClick={() => setShowActual(prev => !prev)}
                />
                <ToolbarButton
                    label='Guides'
                    active={showMarkers}
                    pressed={showMarkers}
                    title={showMarkers ? 'Hide milestone guide lines' : 'Show milestone guide lines'}
                    onClick={() => setShowMarkers(prev => !prev)}
                />
            </>
        )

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
                                showTarget={showTarget}
                                showActual={showActual}
                                showMarkers={showMarkers}
                                now={now}
                            />
                        </div>
                    </div>
                </section>
            )
        }
    } else {
        stageClassName = 'planning_overview_stage issues_overview_chart'
        contextControls = (
            <>
                <ToolbarSelect
                    value={scope}
                    ariaLabel='Select issue overview scope'
                    title='Filter issue statistics by milestone scope'
                    onChange={event => onSelectScope(event.currentTarget.value)}
                >
                    <option value='all'>All issues</option>
                    <option value='unscheduled'>Backlog (Unscheduled)</option>
                    {activeMilestones.map(milestone => (
                        <option key={milestone.milestoneId} value={milestone.milestoneId}>
                            {milestone.label}
                        </option>
                    ))}
                </ToolbarSelect>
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
                    scope={scope}
                    showWorkload={showWorkload}
                    showLateList={showLateList}
                    onSelectIssue={onSelectIssue}
                />
            )
        }
    }

    const toolbarControls = (
        <>
            {stageSwitcher}
            <ToolbarSeparator/>
            {contextControls}
        </>
    )

    return (
        <OverviewChartStage
            className={stageClassName}
            toolbarLabel='Planning overview toolbar'
            toolbarControls={toolbarControls}
            toolbarActions={toolbarActions}
            actionsMenuOpen={actionsMenuOpen}
            resetLabel='Reset stage view'
            onResetView={handleResetView}
            kpis={kpis}
            emptyState={emptyState}
        >
            {bodyContent}
        </OverviewChartStage>
    )
}
