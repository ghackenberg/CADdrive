import * as React from 'react'

import { VersionRead } from 'productboard-common'

import { formatSemVer } from '../../functions/semver'
import { formatDateHourMinute } from '../../functions/time'
import { SimulationListItem } from '../../hooks/useModelSimulations'
import { PlayIcon, StabilityTestIcon } from '../icons/EditorIcons'
import { SignatureSidebarEmpty } from '../layout/SignatureSidebar'
import { SignatureTabItem, SignatureTabs } from '../tabs/SignatureTabs'

export type SimulationHistoryFilter = 'all' | 'snapshot' | 'issues'

export interface SimulationHistoryListProps {
    simulations: SimulationListItem[]
    versions?: VersionRead[]
    currentVersionId: string
    currentModelSignature: string
    selectedSimulationId?: string | null
    onSelectSimulation: (item: SimulationListItem) => void
    onGoToNewRun?: () => void
}

function normalizeVersionId(versionId: string | null | undefined): string | null {
    if (!versionId || versionId === 'new') {
        return null
    }
    return versionId
}

export const SimulationHistoryList: React.FC<SimulationHistoryListProps> = ({
    simulations,
    versions,
    currentVersionId,
    currentModelSignature,
    selectedSimulationId,
    onSelectSimulation,
    onGoToNewRun
}) => {
    const [filter, setFilter] = React.useState<SimulationHistoryFilter>('all')

    const normalizedCurrentVersionId = normalizeVersionId(currentVersionId)

    const versionById = React.useMemo(() => {
        const map = new Map<string, VersionRead>()
        if (versions) {
            for (const version of versions) {
                map.set(version.versionId, version)
            }
        }
        return map
    }, [versions])

    const snapshotCount = React.useMemo(
        () => simulations.filter(item => (item.versionId ?? null) === normalizedCurrentVersionId).length,
        [normalizedCurrentVersionId, simulations]
    )

    const issuesCount = React.useMemo(
        () => simulations.filter(item => item.verdictLevel === 'red' || item.verdictLevel === 'yellow').length,
        [simulations]
    )

    const filteredSimulations = React.useMemo(() => {
        if (filter === 'snapshot') {
            return simulations.filter(item => (item.versionId ?? null) === normalizedCurrentVersionId)
        }
        if (filter === 'issues') {
            return simulations.filter(item => item.verdictLevel === 'red' || item.verdictLevel === 'yellow')
        }
        return simulations
    }, [filter, normalizedCurrentVersionId, simulations])

    const filterItems = React.useMemo<SignatureTabItem[]>(() => [
        {
            id: 'all',
            label: 'All',
            badge: simulations.length > 0 ? simulations.length : undefined
        },
        {
            id: 'snapshot',
            label: 'This Snapshot',
            badge: snapshotCount > 0 ? snapshotCount : undefined
        },
        {
            id: 'issues',
            label: 'Issues',
            badge: issuesCount > 0 ? issuesCount : undefined
        }
    ], [issuesCount, simulations.length, snapshotCount])

    if (simulations.length === 0) {
        return (
            <SignatureSidebarEmpty
                className='fem-history-empty'
                icon={<StabilityTestIcon/>}
                title='No saved simulations yet'
                description='Run a strength test and save it to compare builds over time.'
                action={onGoToNewRun ? (
                    <button
                        type='button'
                        className='button fill green fem-history-empty-cta'
                        onClick={onGoToNewRun}
                    >
                        <PlayIcon/>
                        <span>Go to New Run</span>
                    </button>
                ) : undefined}
            />
        )
    }

    return (
        <div className='fem-history-view'>
            <SignatureTabs
                mode='filter'
                variant='segmented'
                size='sm'
                overflow='scroll'
                ariaLabel='Filter saved simulations'
                idPrefix='fem-history-filter'
                className='fem-history-filters'
                items={filterItems}
                activeId={filter}
                onChange={id => setFilter(id as SimulationHistoryFilter)}
            />

            {filteredSimulations.length === 0 ? (
                <SignatureSidebarEmpty
                    className='fem-history-empty'
                    icon={<StabilityTestIcon/>}
                    title={filter === 'issues' ? 'No issues in saved runs' : 'No runs for this snapshot'}
                    description={
                        filter === 'issues'
                            ? 'All saved strength tests passed cleanly!'
                            : 'No saved strength tests belong to this snapshot yet.'
                    }
                    action={
                        <button
                            type='button'
                            className='button stroke blue fem-history-empty-cta'
                            onClick={() => setFilter('all')}
                        >
                            <span>Show all runs</span>
                        </button>
                    }
                />
            ) : (
                <ul className='fem-history-list' aria-label='Saved strength tests'>
                    {filteredSimulations.map(item => {
                        const matchedVersion = item.versionId ? versionById.get(item.versionId) : undefined
                        const isCurrentBuild = Boolean(
                            currentModelSignature
                            && item.modelSignature
                            && item.modelSignature === currentModelSignature
                        )
                        const isSelected = selectedSimulationId === item.id

                        return (
                            <li key={item.id} className='fem-history-item'>
                                <button
                                    type='button'
                                    className={`fem-history-card level-${item.verdictLevel}${isSelected ? ' is-selected' : ''}`}
                                    aria-pressed={isSelected}
                                    onClick={() => onSelectSimulation(item)}
                                >
                                    <div className='fem-history-card-top'>
                                        <span className={`fem-history-dot level-${item.verdictLevel}`} aria-hidden='true'/>
                                        <span className='fem-history-card-title' title={item.title}>
                                            {item.title}
                                        </span>
                                        <div className='fem-history-badges'>
                                            {item.source === 'draft' && (
                                                <span className='fem-history-badge is-draft'>Draft</span>
                                            )}
                                            {matchedVersion && (
                                                <span className='fem-history-badge is-version'>
                                                    v{formatSemVer(matchedVersion)}
                                                </span>
                                            )}
                                            {isCurrentBuild && (
                                                <span className='fem-history-badge is-current'>Current</span>
                                            )}
                                        </div>
                                    </div>

                                    <p className='fem-history-card-headline' title={item.headline}>
                                        {item.headline}
                                    </p>

                                    <div className='fem-history-card-meta'>
                                        <span className='fem-history-card-time'>
                                            {formatDateHourMinute(new Date(item.created))}
                                        </span>
                                        {item.source === 'cloud' && (
                                            <span className='fem-history-card-comments'>
                                                {item.commentCount === 1 ? '1 comment' : `${item.commentCount} comments`}
                                            </span>
                                        )}
                                    </div>
                                </button>
                            </li>
                        )
                    })}
                </ul>
            )}
        </div>
    )
}
