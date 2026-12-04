import * as React from 'react'
import { useState } from 'react'

import { IssueRead, MemberRead, MemberRole } from 'productboard-common'

import { OverviewChartStage, OverviewKpiItem } from './OverviewChartStage'
import {
    computeMembersCircleData,
    MembersCircleMetric,
    MembersCircleNode
} from '../../functions/overviewCharts'
import { useAuthorizedFileUrls, useUsersMap } from '../../hooks/map'
import { MembersIcon } from '../icons/EditorIcons'
import { ToolbarButton, ToolbarDropdownItem, ToolbarGroup, ToolbarSelect, ToolbarSeparator } from '../toolbar/Toolbar'

export interface MembersCircleChartProps {
    productId: string
    members: MemberRead[]
    issues: IssueRead[]
    toolbarActions?: ToolbarDropdownItem[]
    toolbarLabel?: string
    actionsMenuOpen?: boolean
    onSelectMember?: (member: MemberRead) => void
}

function sanitizeClipId(value: string): string {
    return value.replace(/[^a-zA-Z0-9_-]/g, '_')
}

export const MembersCircleChart: React.FC<MembersCircleChartProps> = ({
    productId,
    members,
    issues,
    toolbarActions = [],
    toolbarLabel = 'Team members chart toolbar',
    actionsMenuOpen = false,
    onSelectMember
}) => {
    const [metric, setMetric] = useState<MembersCircleMetric>('all')
    const [roleFilter, setRoleFilter] = useState<'all' | MemberRole>('all')
    const [showLabels, setShowLabels] = useState(true)
    const [focusedUserId, setFocusedUserId] = useState<string>()

    const memberUserIds = React.useMemo(
        () => members.filter(m => !m.deleted).map(m => m.userId),
        [members]
    )

    const usersById = useUsersMap(memberUserIds)

    const avatarFileIds = React.useMemo(() => {
        const files: Record<string, string | undefined> = {}
        for (const userId of memberUserIds) {
            const user = usersById[userId]
            if (user && user.pictureId && !user.deleted) {
                files[userId] = `${user.userId}/${user.pictureId}.jpg`
            }
        }
        return files
    }, [memberUserIds, usersById])

    const avatarUrls = useAuthorizedFileUrls(avatarFileIds, productId)

    const model = computeMembersCircleData({
        members,
        issues,
        usersById,
        metric,
        roleFilter
    })

    function handleResetView() {
        setMetric('all')
        setRoleFilter('all')
        setShowLabels(true)
        setFocusedUserId(undefined)
    }

    const activeNode: MembersCircleNode | undefined = (
        model.nodes.find(node => node.userId === focusedUserId) ||
        model.nodes[0]
    )

    const { summary } = model

    const kpis: OverviewKpiItem[] = [
        {
            key: 'members',
            label: 'Team members',
            value: summary.totalMembers,
            detail: `${summary.roleCounts.manager} manager · ${summary.roleCounts.engineer} engineer · ${summary.roleCounts.customer} customer`,
            tone: 'default'
        },
        {
            key: 'assignments',
            label: metric === 'open' ? 'Open assignments' : 'Assigned issues',
            value: metric === 'open' ? summary.openAssignedIssues : summary.totalAssignedIssues,
            detail: `Across ${summary.visibleMembers} visible member${summary.visibleMembers === 1 ? '' : 's'}`,
            tone: 'info'
        },
        {
            key: 'unassigned',
            label: 'Unassigned open',
            value: summary.unassignedOpenIssues,
            detail: 'Open issues needing an owner',
            tone: summary.unassignedOpenIssues > 0 ? 'warning' : 'success'
        },
        {
            key: 'max-load',
            label: 'Top workload',
            value: summary.maxMetricCount,
            detail: 'Highest assigned count in view',
            tone: 'default'
        }
    ]

    const toolbarControls = (
        <>
            <ToolbarGroup label='Circle scale metric'>
                <ToolbarButton
                    label='All Issues'
                    active={metric === 'all'}
                    pressed={metric === 'all'}
                    title='Scale member circles by all assigned issues'
                    onClick={() => setMetric('all')}
                />
                <ToolbarButton
                    label='Open Issues'
                    active={metric === 'open'}
                    pressed={metric === 'open'}
                    title='Scale member circles by open assigned issues'
                    onClick={() => setMetric('open')}
                />
            </ToolbarGroup>
            <ToolbarSeparator/>
            <ToolbarSelect
                value={roleFilter}
                ariaLabel='Filter members by role'
                title='Filter team circle by member role'
                onChange={event => setRoleFilter(event.currentTarget.value as 'all' | MemberRole)}
            >
                <option value='all'>All roles</option>
                <option value='manager'>Managers</option>
                <option value='engineer'>Engineers</option>
                <option value='customer'>Customers</option>
            </ToolbarSelect>
            <ToolbarButton
                label='Labels'
                active={showLabels}
                pressed={showLabels}
                title={showLabels ? 'Hide member name and role labels' : 'Show member name and role labels'}
                onClick={() => setShowLabels(prev => !prev)}
            />
        </>
    )

    return (
        <OverviewChartStage
            className='members_circle_chart'
            toolbarLabel={toolbarLabel}
            toolbarControls={toolbarControls}
            toolbarActions={toolbarActions}
            actionsMenuOpen={actionsMenuOpen}
            resetLabel='Reset team view'
            onResetView={handleResetView}
            kpis={kpis}
            emptyState={summary.totalMembers === 0 ? {
                icon: <MembersIcon size={32}/>,
                title: 'No team members',
                description: 'Add members to visualize team roles and assigned issue distribution.'
            } : undefined}
        >
            <section className='overview-card'>
                <div className='overview-card-header'>
                    <div className='overview-card-title-group'>
                        <h3 className='overview-card-title'>Team Circle & Role Distribution</h3>
                        <p className='overview-card-subtitle'>
                            Node size reflects {metric === 'open' ? 'open' : 'total'} assigned issues; ring color and style denote role
                        </p>
                    </div>
                </div>

                {model.nodes.length === 0 ? (
                    <div className='overview-empty-card'>
                        <p>No members match the selected role filter.</p>
                        <ToolbarButton label='Show all roles' onClick={() => setRoleFilter('all')}/>
                    </div>
                ) : (
                    <div className='members-circle-canvas'>
                        <svg
                            className='members-circle-svg'
                            viewBox={`0 0 ${model.width} ${model.height}`}
                            role='img'
                            aria-label='Team members circle chart scaled by assigned issues'
                        >
                            <defs>
                                {model.nodes.map(node => {
                                    const avatarRadius = Math.max(8, node.radius - 4)
                                    const clipId = `member-avatar-clip-${sanitizeClipId(productId)}-${sanitizeClipId(node.memberId)}`
                                    return (
                                        <clipPath key={clipId} id={clipId}>
                                            <circle cx={node.x} cy={node.y} r={avatarRadius}/>
                                        </clipPath>
                                    )
                                })}
                            </defs>

                            {model.orbitRadius > 0 && (
                                <g className='members-circle-backdrop'>
                                    <circle
                                        className='members-orbit-ring'
                                        cx={model.cx}
                                        cy={model.cy}
                                        r={model.orbitRadius}
                                    />
                                    {model.nodes.map(node => (
                                        <line
                                            key={`spoke-${node.memberId}`}
                                            className='members-spoke-line'
                                            x1={model.cx}
                                            y1={model.cy}
                                            x2={node.x}
                                            y2={node.y}
                                        />
                                    ))}
                                    <circle
                                        className='members-hub-circle'
                                        cx={model.cx}
                                        cy={model.cy}
                                        r={36}
                                    />
                                    <text
                                        className='members-hub-count'
                                        x={model.cx}
                                        y={model.cy - 2}
                                        textAnchor='middle'
                                    >
                                        {summary.visibleMembers}
                                    </text>
                                    <text
                                        className='members-hub-caption'
                                        x={model.cx}
                                        y={model.cy + 14}
                                        textAnchor='middle'
                                    >
                                        {summary.visibleMembers === 1 ? 'Member' : 'Members'}
                                    </text>
                                </g>
                            )}

                            {model.nodes.map(node => {
                                const avatarRadius = Math.max(8, node.radius - 4)
                                const clipId = `member-avatar-clip-${sanitizeClipId(productId)}-${sanitizeClipId(node.memberId)}`
                                const avatarHref = avatarUrls[node.userId]
                                const iconSize = Number((avatarRadius * 1.25).toFixed(1))
                                const badgeX = Number((node.x + node.radius * 0.72).toFixed(1))
                                const badgeY = Number((node.y - node.radius * 0.72).toFixed(1))
                                const isFocused = activeNode?.userId === node.userId
                                const nameY = node.labelSide === 'top'
                                    ? Number((node.y - node.radius - 22).toFixed(1))
                                    : Number((node.y + node.radius + 14).toFixed(1))
                                const rolePillY = node.labelSide === 'top'
                                    ? Number((node.y - node.radius - 17).toFixed(1))
                                    : Number((node.y + node.radius + 19).toFixed(1))

                                return (
                                    <g
                                        key={node.memberId}
                                        className={`member-circle-node role-${node.role}${isFocused ? ' is-focused' : ''}`}
                                        data-user-id={node.userId}
                                        data-role={node.role}
                                        data-issues={node.metricCount}
                                        data-radius={node.radius}
                                        onMouseEnter={() => setFocusedUserId(node.userId)}
                                        onClick={() => {
                                            setFocusedUserId(node.userId)
                                            onSelectMember?.(node.member)
                                        }}
                                    >
                                        <title>
                                            {`${node.name} (${node.roleVisual.label}) — ${node.assignedOpen} open, ${node.assignedClosed} closed (${node.assignedTotal} assigned)`}
                                        </title>

                                        {node.roleVisual.ringStyle === 'double' && (
                                            <circle
                                                className='member-role-outer-ring'
                                                cx={node.x}
                                                cy={node.y}
                                                r={Number((node.radius + 4).toFixed(1))}
                                                fill='none'
                                                stroke={node.roleVisual.stroke}
                                                strokeWidth={1.75}
                                                opacity={0.55}
                                            />
                                        )}

                                        <circle
                                            className='member-role-ring'
                                            cx={node.x}
                                            cy={node.y}
                                            r={node.radius}
                                            fill={node.roleVisual.fillTint}
                                            stroke={node.roleVisual.stroke}
                                            strokeWidth={node.role === 'manager' ? 3.5 : 3}
                                            strokeDasharray={node.roleVisual.dashArray}
                                        />

                                        {avatarHref ? (
                                            <image
                                                href={avatarHref}
                                                x={node.x - avatarRadius}
                                                y={node.y - avatarRadius}
                                                width={avatarRadius * 2}
                                                height={avatarRadius * 2}
                                                preserveAspectRatio='xMidYMid slice'
                                                clipPath={`url(#${clipId})`}
                                            />
                                        ) : (
                                            <g className='member-avatar-placeholder' clipPath={`url(#${clipId})`}>
                                                <circle
                                                    cx={node.x}
                                                    cy={node.y}
                                                    r={avatarRadius}
                                                    fill='var(--header-ink, #1f2328)'
                                                />
                                                <svg
                                                    x={Number((node.x - iconSize / 2).toFixed(1))}
                                                    y={Number((node.y - iconSize / 2).toFixed(1))}
                                                    width={iconSize}
                                                    height={iconSize}
                                                    viewBox='0 0 24 24'
                                                    fill='none'
                                                    stroke='#ffffff'
                                                    strokeWidth={2}
                                                    strokeLinecap='round'
                                                    strokeLinejoin='round'
                                                    aria-hidden='true'
                                                >
                                                    <path d='M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2'/>
                                                    <circle cx='12' cy='7' r='4'/>
                                                </svg>
                                            </g>
                                        )}

                                        <circle
                                            cx={badgeX}
                                            cy={badgeY}
                                            r={10}
                                            fill={node.roleVisual.badgeBg}
                                            stroke='#ffffff'
                                            strokeWidth={2}
                                        />
                                        <text
                                            className='member-count-text'
                                            x={badgeX}
                                            y={badgeY + 3.5}
                                            textAnchor='middle'
                                        >
                                            {node.metricCount}
                                        </text>

                                        {showLabels && (
                                            <g className='member-node-labels'>
                                                <text
                                                    className='member-node-name'
                                                    x={node.x}
                                                    y={nameY}
                                                    textAnchor='middle'
                                                >
                                                    {node.shortName}
                                                </text>
                                                <rect
                                                    x={Number((node.x - 28).toFixed(1))}
                                                    y={rolePillY}
                                                    width={56}
                                                    height={14}
                                                    rx={7}
                                                    fill={node.roleVisual.badgeBg}
                                                />
                                                <text
                                                    className='member-node-role-text'
                                                    x={node.x}
                                                    y={rolePillY + 10.5}
                                                    textAnchor='middle'
                                                    fill={node.roleVisual.badgeText}
                                                >
                                                    {node.roleVisual.shortLabel}
                                                </text>
                                            </g>
                                        )}
                                    </g>
                                )
                            })}
                        </svg>
                    </div>
                )}

                <div className='members-circle-footer'>
                    <div className='members-role-legend'>
                        <span className='members-role-legend-item'>
                            <span className='members-role-ring-sample role-manager'/>
                            Manager (double red ring)
                        </span>
                        <span className='members-role-legend-item'>
                            <span className='members-role-ring-sample role-engineer'/>
                            Engineer (solid green ring)
                        </span>
                        <span className='members-role-legend-item'>
                            <span className='members-role-ring-sample role-customer'/>
                            Customer (dashed blue ring)
                        </span>
                    </div>

                    {activeNode && (
                        <div className='members-selected-pill'>
                            <strong>{activeNode.name}</strong>
                            <span className={`badge role ${activeNode.role}`}>{activeNode.role}</span>
                            <span>
                                {activeNode.assignedOpen} open · {activeNode.assignedClosed} closed ({activeNode.assignedTotal} total)
                            </span>
                        </div>
                    )}
                </div>
            </section>
        </OverviewChartStage>
    )
}
