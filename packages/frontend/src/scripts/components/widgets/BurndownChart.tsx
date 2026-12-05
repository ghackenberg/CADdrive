import * as React from 'react'
import { useState } from 'react'

import { CartesianGrid, Label, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from 'recharts'

import { formatDate, formatDateHourMinute, formatMonth, formatTime } from '../../functions/time'
import { RotateIcon } from '../icons/EditorIcons'
import {
    Toolbar,
    ToolbarButton,
    ToolbarDropdown,
    ToolbarDropdownItem,
    ToolbarSeparator,
    ToolbarSpacer
} from '../toolbar/Toolbar'

function monthTickFormatter(time: number) {
    return formatMonth(new Date(time))
}

function dateTickFormatter(time: number) {
    return formatDate(new Date(time))
}

function dateHourMinuteTickFormatter(time: number) {
    return formatDateHourMinute(new Date(time))
}

function timeTickFormatter(time: number) {
    return formatTime(new Date(time))
}

export interface BurndownChartCanvasProps {
    start: number
    end: number
    total: number
    actual: { time: number, actual: number }[]
    showTarget?: boolean
    showActual?: boolean
    showMarkers?: boolean
    now?: number
}

export interface BurndownChartProps {
    start: number
    end: number
    total: number
    actual: { time: number, actual: number }[]
    showToolbar?: boolean
    toolbarActions?: ToolbarDropdownItem[]
    toolbarLabel?: string
    actionsMenuOpen?: boolean
}

export const BurndownChartCanvas: React.FC<BurndownChartCanvasProps> = props => {
    const {
        showTarget = true,
        showActual = true,
        showMarkers = true
    } = props

    let start = Math.min(props.start, props.end)
    let end = Math.max(props.start, props.end)

    const span = end - start
    const now = props.now ?? Date.now()

    const startDate = new Date(start)
    const endDate = new Date(end)

    const startDateString = dateTickFormatter(start)
    const endDateString = dateTickFormatter(end)

    let step: number | undefined

    if (span <= 1000 * 60 * 60 * 2) {
        step = 1000 * 60
        startDate.setMinutes(startDate.getMinutes(), 0, 0)
        start = startDate.getTime()
        endDate.setMinutes(endDate.getMinutes() + 1, 0, 0)
        end = endDate.getTime()
    } else if (span <= 1000 * 60 * 60 * 24 * 2) {
        step = 1000 * 60 * 60
        startDate.setHours(startDate.getHours(), 0, 0, 0)
        start = startDate.getTime()
        endDate.setHours(endDate.getHours() + 1, 0, 0, 0)
        end = endDate.getTime()
    } else if (span <= 1000 * 60 * 60 * 24 * 48) {
        step = 1000 * 60 * 60 * 24
        startDate.setDate(startDate.getDate())
        startDate.setHours(0, 0, 0, 0)
        start = startDate.getTime()
        endDate.setDate(endDate.getDate() + 1)
        endDate.setHours(0, 0, 0, 0)
        end = endDate.getTime()
    } else {
        startDate.setMonth(startDate.getMonth(), 2)
        startDate.setHours(0, 0, 0, 0)
        start = startDate.getTime()
        endDate.setMonth(endDate.getMonth() + 1, 2)
        endDate.setHours(0, 0, 0, 0)
        end = endDate.getTime()
    }

    const total = props.total
    const actual = props.actual
    const padding = 50
    const domain = [start, end]

    const ticks: number[] = []
    if (step) {
        for (let i = start; i <= end; i += step) {
            ticks.push(i)
        }
    } else {
        while (startDate <= endDate) {
            ticks.push(startDate.getTime())
            startDate.setMonth(startDate.getMonth() + 1)
        }
    }

    let tickFormatter: (timestamp: number) => string
    if (step) {
        if (step <= 1000 * 60 * 60 * 24 * 2) {
            if (startDateString == endDateString) {
                tickFormatter = timeTickFormatter
            } else {
                tickFormatter = dateHourMinuteTickFormatter
            }
        } else {
            tickFormatter = dateTickFormatter
        }
    } else {
        tickFormatter = monthTickFormatter
    }

    let height: number
    if (step) {
        if (step <= 1000 * 60 * 60 * 24 * 2) {
            if (startDateString == endDateString) {
                height = 70
            } else {
                height = 125
            }
        } else {
            height = 90
        }
    } else {
        height = 80
    }

    const initialTarget = [{ time: start, target: total }, { time: end, target: 0 }]
    const [target, setTarget] = useState(initialTarget)

    React.useEffect(() => {
        setTarget([{ time: props.start, target: total }, { time: props.end, target: 0 }])
    }, [props.start, props.end, total])

    return (
        <div className='burndown-chart-canvas'>
            <ResponsiveContainer width='100%' height='100%'>
                <LineChart margin={{ top: 20, left: 20, right: 20, bottom: 20 }}>
                    <CartesianGrid/>
                    <XAxis dataKey='time' type='number' scale='time' domain={domain} ticks={ticks} tickFormatter={tickFormatter} height={height} angle={-45} fontSize={12} textAnchor='end' padding={{ left: padding, right: padding }}>
                        <Label value='Time' fontWeight='bold' position='bottom' offset={-20}/>
                    </XAxis>
                    <YAxis dataKey='target' domain={[0, total]} allowDecimals={false} interval={0} tickFormatter={value => `${Math.round(value)}`} fontSize={12} padding={{ top: padding }}>
                        <Label value='Open issue count' angle={-90} fontWeight='bold'/>
                    </YAxis>
                    <Legend/>
                    {showMarkers && now >= props.start && now <= props.end && (
                        <ReferenceLine x={now} label={{ value: 'Now', position: now <= (start + end) / 2 ? 'right' : 'left', fill: 'gray', fontWeight: 'bold' }} stroke='gray' strokeWidth={2} strokeDasharray='6 6'/>
                    )}
                    {showMarkers && (
                        <ReferenceLine x={props.start} label={{ value: 'Start', position: 'left', fill: 'red', fontWeight: 'bold', offset: 10 }} stroke='red' strokeWidth={2} strokeDasharray='6 6'/>
                    )}
                    {showMarkers && (
                        <ReferenceLine x={props.end} label={{ value: 'End', position: 'right', fill: 'red', fontWeight: 'bold', offset: 10 }} stroke='red' strokeWidth={2} strokeDasharray='6 6'/>
                    )}
                    {showMarkers && (
                        <ReferenceLine y={total} label={{ value: 'Total issue count', position: 'top', fill: 'black', fontWeight: 'bold', offset: 10 }} stroke='black' strokeWidth={2} strokeDasharray='6 6'/>
                    )}
                    {showTarget && (
                        <Line name='Target burndown' isAnimationActive={false} data={target} dataKey='target' stroke='green' strokeWidth={2} strokeDasharray='6 6' dot={{ fill: 'rgb(215,215,215)', stroke: 'green', strokeDasharray: '' }}/>
                    )}
                    {showActual && (
                        <Line name='Actual burndown' isAnimationActive={false} data={actual} dataKey='actual' stroke='blue' strokeWidth={2} dot={{ fill: 'blue', stroke: 'blue' }}/>
                    )}
                </LineChart>
            </ResponsiveContainer>
        </div>
    )
}

export const BurndownChartWidget: React.FC<BurndownChartProps> = props => {
    const {
        showToolbar = false,
        toolbarActions = [],
        toolbarLabel,
        actionsMenuOpen = false
    } = props

    const [showTarget, setShowTarget] = useState(true)
    const [showActual, setShowActual] = useState(true)
    const [showMarkers, setShowMarkers] = useState(true)

    const dropdownItems: ToolbarDropdownItem[] = [
        {
            key: 'reset-chart-view',
            label: 'Reset chart view',
            icon: <RotateIcon size={16}/>,
            onSelect: () => {
                setShowTarget(true)
                setShowActual(true)
                setShowMarkers(true)
            }
        }
    ]
    if (toolbarActions.length > 0) {
        dropdownItems.push({ kind: 'separator', key: 'chart-actions-separator' }, ...toolbarActions)
    }

    return (
        <div className='widget burndown_chart'>
            {showToolbar && (
                <Toolbar label={toolbarLabel || 'Burndown chart toolbar'}>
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
                    <ToolbarSeparator/>
                    <ToolbarButton
                        label='Guides'
                        active={showMarkers}
                        pressed={showMarkers}
                        title={showMarkers ? 'Hide milestone guide lines' : 'Show milestone guide lines'}
                        onClick={() => setShowMarkers(prev => !prev)}
                    />
                    <ToolbarSpacer/>
                    <ToolbarDropdown
                        label='Actions'
                        align='right'
                        defaultOpen={actionsMenuOpen}
                        items={dropdownItems}
                    />
                </Toolbar>
            )}
            <BurndownChartCanvas
                start={props.start}
                end={props.end}
                total={props.total}
                actual={props.actual}
                showTarget={showTarget}
                showActual={showActual}
                showMarkers={showMarkers}
            />
        </div>
    )
}