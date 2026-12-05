import * as React from 'react'

import { Object3D } from 'three'

import { VersionRead } from 'productboard-common'
import { AbstractOperation } from 'productboard-ldraw'

import { SimulationDetailView } from './SimulationDetailView'
import { SimulationHistoryList } from './SimulationHistoryList'
import { collectObjectPathsByIds } from '../../functions/editor'
import { MAX_FEM_WARP_SCALE } from '../../functions/femOverlay'
import { humanizeOperationType } from '../../functions/plainLabels'
import {
    FEM_COLOR_MODES,
    GRAVITY_PRESETS,
    GravityPreset,
    PUSH_LOAD_PRESETS,
    PushLoadPreset,
    UseFemSimulationResult
} from '../../hooks/useFemSimulation'
import {
    buildDefaultSimulationTitle,
    SimulationListItem,
    UseModelSimulationsResult
} from '../../hooks/useModelSimulations'
import {
    CloseIcon,
    HideIcon,
    PinIcon,
    PlayIcon,
    SaveIcon,
    SearchIcon,
    ShowIcon,
    StabilityTestIcon,
    StopIcon
} from '../icons/EditorIcons'
import { SignatureSidebarEmpty } from '../layout/SignatureSidebar'
import { SignatureTabItem, SignatureTabPanel, SignatureTabs } from '../tabs/SignatureTabs'
import { ToolbarButton } from '../toolbar/Toolbar'
import type { EditorSlotBridge, EditorSlotBundle } from '../views/ProductVersionEditor'

export const FEM_SIMULATION_TAB_ID = 'simulation'

export type SimulationSubTab = 'new' | 'history'

export interface SimulationPanelProps {
    simulation: UseFemSimulationResult
    selectedObjects: Object3D[]
    onSelectPartById?: (partId: string) => void
    historyCount?: number
    historyContent?: React.ReactNode
    productId?: string
    versionId?: string
    versions?: VersionRead[]
    operations?: AbstractOperation[]
    effectiveOperationIndex?: number
    hasUnsavedChanges?: boolean
    canCreateSimulation?: boolean
    canComment?: boolean
    canModerateComments?: boolean
    currentUserId?: string
    onSelectOperation?: (index: number) => void
    onOpenSnapshot?: (versionId: string) => void
    modelSimulations?: UseModelSimulationsResult
    requestedSimulation?: { simulationId: string; nonce: number } | null
}

export interface FemEditorSlotBridge extends EditorSlotBridge {
    versions?: VersionRead[]
    operations?: AbstractOperation[]
    effectiveOperationIndex?: number
    hasUnsavedChanges?: boolean
    canCreateSimulation?: boolean
    canComment?: boolean
    canModerateComments?: boolean
    currentUserId?: string
    onSelectOperation?: (index: number) => void
    onOpenSnapshot?: (versionId: string) => void
}

const GRAVITY_SHORT_LABELS: Record<GravityPreset, string> = {
    normal: '1× Earth',
    heavy: '40× Heavy',
    super: '200× Extreme'
}

function PushLoadBadgeIcon({ preset }: { preset: PushLoadPreset }) {
    if (preset === 'none') {
        return (
            <svg className='fem-choice-svg' viewBox='0 0 32 32' aria-hidden='true'>
                <circle cx='16' cy='16' r='11' fill='#f3f4f6' stroke='#9ca3af' strokeWidth='2' strokeDasharray='3 3'/>
                <path d='M11 17c1.8-2.4 4.4-3.4 9-3.4-1.2 3.8-3.8 6-7.6 6.4' fill='#e5e7eb' stroke='#6b7280' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'/>
            </svg>
        )
    }
    if (preset === 'apple') {
        return (
            <svg className='fem-choice-svg' viewBox='0 0 32 32' aria-hidden='true'>
                <path d='M16 9c0-2.5 1.5-4 4-4' fill='none' stroke='#15803d' strokeWidth='2.2' strokeLinecap='round'/>
                <path d='M16 10c-4-2-9 1-9 7 0 5.5 3.8 10 7.2 10 1 0 1.4-.4 1.8-.4s.8.4 1.8.4C21.2 27 25 22.5 25 17c0-6-5-9-9-7z' fill='#f87171' stroke='#dc2626' strokeWidth='2'/>
                <ellipse cx='12.5' cy='15' rx='1.4' ry='2.4' fill='#fee2e2'/>
            </svg>
        )
    }
    if (preset === 'book') {
        return (
            <svg className='fem-choice-svg' viewBox='0 0 32 32' aria-hidden='true'>
                <rect x='6' y='7' width='19' height='18' rx='2.5' fill='#93c5fd' stroke='#1d4ed8' strokeWidth='2'/>
                <line x1='10' y1='7' x2='10' y2='25' stroke='#1d4ed8' strokeWidth='2'/>
                <line x1='13' y1='13' x2='21' y2='13' stroke='#eff6ff' strokeWidth='2' strokeLinecap='round'/>
                <line x1='13' y1='17' x2='19' y2='17' stroke='#eff6ff' strokeWidth='2' strokeLinecap='round'/>
            </svg>
        )
    }
    return (
        <svg className='fem-choice-svg' viewBox='0 0 32 32' aria-hidden='true'>
            <rect x='5' y='11' width='22' height='14' rx='2.5' fill='#fb923c' stroke='#c2410c' strokeWidth='2'/>
            <circle cx='11' cy='9' r='2.2' fill='#fdba74' stroke='#c2410c' strokeWidth='1.8'/>
            <circle cx='21' cy='9' r='2.2' fill='#fdba74' stroke='#c2410c' strokeWidth='1.8'/>
            <line x1='9' y1='17' x2='23' y2='17' stroke='#ffedd5' strokeWidth='2' strokeLinecap='round'/>
        </svg>
    )
}

export const SimulationPanel: React.FC<SimulationPanelProps> = ({
    simulation,
    selectedObjects,
    onSelectPartById,
    historyCount = 0,
    historyContent,
    productId,
    versionId,
    versions,
    operations,
    effectiveOperationIndex,
    hasUnsavedChanges = false,
    canCreateSimulation = true,
    canComment = true,
    canModerateComments = false,
    currentUserId,
    onSelectOperation,
    onOpenSnapshot,
    modelSimulations,
    requestedSimulation
}) => {
    const [activeSubTab, setActiveSubTab] = React.useState<SimulationSubTab>(() => (
        requestedSimulation ? 'history' : 'new'
    ))
    const [showPartPicker, setShowPartPicker] = React.useState(false)
    const [selectedHistoryId, setSelectedHistoryId] = React.useState<string | null>(() => (
        requestedSimulation?.simulationId ?? null
    ))
    const [saveTitle, setSaveTitle] = React.useState('')
    const [lastSavedItem, setLastSavedItem] = React.useState<SimulationListItem | null>(null)
    const pendingAppliedItemRef = React.useRef<SimulationListItem | null>(null)
    const prevProductIdRef = React.useRef(productId)
    const lastHandledRequestNonceRef = React.useRef<number | null>(requestedSimulation?.nonce ?? null)
    const panelRef = React.useRef<HTMLDivElement>(null)
    const clearSimulationErrors = modelSimulations?.clearErrors

    const {
        descriptors,
        partCount,
        modelSignature,
        gravityPreset,
        setGravityPreset,
        pushLoadPreset,
        setPushLoadPreset,
        fixedPartIds,
        toggleFixedPart,
        toggleFixedForObjects,
        areObjectsFixed,
        resolveObjectPartIds,
        clearFixedParts,
        warpScale,
        setWarpScale,
        ghostMode,
        setGhostMode,
        overlayVisible,
        setOverlayVisible,
        wiggleActive,
        toggleWiggle,
        showSupportHint,
        setShowSupportHint,
        hasSupportHint,
        setHoveredPartId,
        hasStaleResult,
        colorMode,
        setColorMode,
        status,
        progressPct,
        progressMessage,
        result,
        feedback,
        errorMessage,
        startSimulation,
        rerunWithConfig,
        applyPersistedResult,
        stopSimulation,
        resetSimulation
    } = simulation

    React.useEffect(() => {
        if (prevProductIdRef.current === productId) {
            return
        }
        prevProductIdRef.current = productId
        lastHandledRequestNonceRef.current = null
        setSelectedHistoryId(null)
        setLastSavedItem(null)
        setSaveTitle('')
    }, [productId])

    React.useEffect(() => {
        if (!requestedSimulation || requestedSimulation.nonce === lastHandledRequestNonceRef.current) {
            return
        }
        lastHandledRequestNonceRef.current = requestedSimulation.nonce
        clearSimulationErrors?.()
        setSelectedHistoryId(requestedSimulation.simulationId)
        setActiveSubTab('history')
    }, [clearSimulationErrors, requestedSimulation])

    React.useEffect(() => {
        if (pendingAppliedItemRef.current && result) {
            setLastSavedItem(pendingAppliedItemRef.current)
            setSaveTitle('')
            pendingAppliedItemRef.current = null
        } else {
            setLastSavedItem(null)
            setSaveTitle('')
        }
    }, [result])

    React.useEffect(() => {
        setHoveredPartId(null)
    }, [activeSubTab, selectedHistoryId, setHoveredPartId])

    React.useEffect(() => {
        if ((status === 'running' || status === 'done' || status === 'error') && panelRef.current) {
            const el = panelRef.current
            el.scrollTo?.({ top: 0, behavior: 'auto' })
            const raf = window.requestAnimationFrame?.(() => {
                el.scrollTop = 0
            })
            return () => {
                if (raf !== undefined) {
                    window.cancelAnimationFrame?.(raf)
                }
            }
        }
        return undefined
    }, [status])

    const isRunning = status === 'running'
    const selectedPartIds = resolveObjectPartIds(selectedObjects)
    const hasSelectedParts = selectedPartIds.length > 0
    const selectedAlreadyFixed = hasSelectedParts && areObjectsFixed(selectedObjects)

    const descriptorById = React.useMemo(() => {
        const map = new Map<string, string>()
        for (const item of descriptors) {
            map.set(item.id, item.label)
        }
        return map
    }, [descriptors])

    const currentOperation = operations && effectiveOperationIndex !== undefined && effectiveOperationIndex >= 0
        ? operations[effectiveOperationIndex]
        : undefined
    const currentOperationId = currentOperation?.operationId ?? null
    const currentOperationIndex = currentOperation && effectiveOperationIndex !== undefined && effectiveOperationIndex >= 0
        ? effectiveOperationIndex
        : null
    const currentOperationLabel = currentOperation && currentOperationIndex !== null
        ? `Step ${currentOperationIndex + 1}: ${humanizeOperationType(currentOperation.type)}`
        : null

    const defaultSaveTitle = React.useMemo(() => {
        if (!feedback) {
            return ''
        }
        return buildDefaultSimulationTitle({
            gravityPreset,
            pushLoadPreset,
            verdictLevel: feedback.level,
            operationLabel: currentOperationLabel
        })
    }, [currentOperationLabel, feedback, gravityPreset, pushLoadPreset])

    const resolvedHistoryCount = modelSimulations ? modelSimulations.simulations.length : historyCount

    const selectedHistoryItem = React.useMemo(() => {
        if (!selectedHistoryId || !modelSimulations) {
            return null
        }
        return modelSimulations.simulations.find(item => item.id === selectedHistoryId)
            ?? (lastSavedItem?.id === selectedHistoryId ? lastSavedItem : null)
    }, [lastSavedItem, modelSimulations, selectedHistoryId])

    const showResultBannerTop = status === 'running' || status === 'error' || (status === 'done' && Boolean(feedback)) || hasStaleResult
    const activeGravityOption = GRAVITY_PRESETS.find(option => option.id === gravityPreset) ?? GRAVITY_PRESETS[0]

    const subNavItems = React.useMemo<SignatureTabItem[]>(() => [
        { id: 'new', label: 'New Run' },
        { id: 'history', label: 'History', badge: resolvedHistoryCount > 0 ? resolvedHistoryCount : undefined }
    ], [resolvedHistoryCount])

    const handleSaveRun = async () => {
        if (!modelSimulations || !result || !feedback || modelSimulations.isSaving) {
            return
        }
        const saved = await modelSimulations.saveSimulation({
            title: saveTitle.trim() || undefined,
            modelSignature,
            gravityPreset,
            pushLoadPreset,
            fixedPartIds,
            verdictLevel: feedback.level,
            headline: feedback.headline,
            hints: feedback.hints,
            summary: result.summary,
            artifact: result,
            operationId: currentOperationId,
            operationIndex: currentOperationIndex,
            operationLabel: currentOperationLabel
        })
        if (saved) {
            setLastSavedItem(saved)
        }
    }

    const handleApplyOverlay = async (item: SimulationListItem) => {
        if (!modelSimulations) {
            return
        }
        const artifact = await modelSimulations.loadArtifact(item)
        if (!artifact) {
            return
        }
        pendingAppliedItemRef.current = item
        const applied = applyPersistedResult(artifact, {
            gravityPreset: item.gravityPreset,
            pushLoadPreset: item.pushLoadPreset,
            fixedPartIds: item.fixedPartIds,
            modelSignature: item.modelSignature
        })
        if (applied) {
            setActiveSubTab('new')
        } else {
            pendingAppliedItemRef.current = null
        }
    }

    const handleRerunFromHistory = (item: SimulationListItem) => {
        pendingAppliedItemRef.current = null
        setLastSavedItem(null)
        setSaveTitle('')
        rerunWithConfig({
            gravityPreset: item.gravityPreset,
            pushLoadPreset: item.pushLoadPreset,
            fixedPartIds: item.fixedPartIds
        })
        setActiveSubTab('new')
    }

    const handleDeleteFromHistory = async (item: SimulationListItem) => {
        if (!modelSimulations) {
            return
        }
        await modelSimulations.deleteSimulation(item)
        if (lastSavedItem?.id === item.id) {
            setLastSavedItem(null)
        }
        setSelectedHistoryId(null)
    }

    const handleJumpToOperation = React.useMemo(() => {
        if (!onSelectOperation) {
            return undefined
        }
        return (operationId: string | null, operationIndex?: number | null) => {
            if (typeof operationIndex === 'number' && operationIndex >= 0) {
                onSelectOperation(operationIndex)
                return
            }
            if (operationId && operations) {
                const matchedIndex = operations.findIndex(op => op.operationId === operationId)
                if (matchedIndex >= 0) {
                    onSelectOperation(matchedIndex)
                }
            }
        }
    }, [onSelectOperation, operations])

    const renderActionOrResult = () => (
        <>
            {status === 'idle' && hasStaleResult && (
                <div className='fem-stale-banner' role='status'>
                    <span>Bricks changed — your settings are still saved!</span>
                    <button
                        type='button'
                        className='button fill blue fem-retest-btn'
                        onClick={startSimulation}
                    >
                        <PlayIcon/>
                        <span>Re-test with changes</span>
                    </button>
                </div>
            )}

            {status === 'done' && hasStaleResult && (
                <div className='fem-stale-banner' role='status'>
                    <span>Viewing a saved run from an earlier brick layout.</span>
                    <button
                        type='button'
                        className='button fill blue fem-retest-btn'
                        onClick={startSimulation}
                    >
                        <PlayIcon/>
                        <span>Re-run on current build</span>
                    </button>
                </div>
            )}

            {status === 'error' && errorMessage && (
                <div className='fem-error-box' role='alert'>
                    {errorMessage}
                </div>
            )}

            {isRunning && (
                <div className='fem-progress-card' role='status' aria-live='polite'>
                    <div className='fem-progress-head'>
                        <span className='fem-progress-label'>{progressMessage}</span>
                        <span className='fem-progress-pct'>{progressPct}%</span>
                    </div>
                    <div className='fem-progress-track'>
                        <div className='fem-progress-fill' style={{ width: `${progressPct}%` }}/>
                    </div>
                    <button
                        type='button'
                        className='button fill red fem-stop-btn'
                        onClick={stopSimulation}
                    >
                        <StopIcon/>
                        <span>Stop</span>
                    </button>
                </div>
            )}

            {status === 'done' && feedback && (
                <section className={`fem-verdict level-${feedback.level}`} aria-label='Strength test result'>
                    <div className='fem-verdict-top'>
                        <div className='fem-ampel' aria-hidden='true'>
                            <span className={`fem-ampel-lamp red ${feedback.level === 'red' ? 'lit' : ''}`}/>
                            <span className={`fem-ampel-lamp yellow ${feedback.level === 'yellow' ? 'lit' : ''}`}/>
                            <span className={`fem-ampel-lamp green ${feedback.level === 'green' ? 'lit' : ''}`}/>
                        </div>
                        <div className='fem-verdict-copy'>
                            <strong>{feedback.headline}</strong>
                        </div>
                    </div>

                    <ul className='fem-hints-list'>
                        {feedback.hints.map((hint, idx) => (
                            <li key={idx}>{hint}</li>
                        ))}
                    </ul>

                    {hasSupportHint && (
                        <button
                            type='button'
                            className={`button ${showSupportHint ? 'fill blue' : 'stroke blue'} fem-tip-btn`}
                            aria-pressed={showSupportHint}
                            onClick={() => setShowSupportHint(!showSupportHint)}
                        >
                            <span>{showSupportHint ? 'Hide 3D support tip' : 'Show tip in 3D'}</span>
                        </button>
                    )}

                    <div className='fem-overlay-controls'>
                        <div className='fem-color-mode-control'>
                            <div className='fem-color-mode-head'>
                                <span className='fem-color-mode-title'>Color View</span>
                                <span className='fem-color-mode-active'>
                                    {FEM_COLOR_MODES.find(mode => mode.id === colorMode)?.label ?? 'Traffic Light'}
                                </span>
                            </div>
                            <div className='fem-color-mode-group' role='group' aria-label='Choose color mode'>
                                {FEM_COLOR_MODES.map(mode => {
                                    const active = colorMode === mode.id
                                    return (
                                        <button
                                            key={mode.id}
                                            type='button'
                                            className={`fem-color-mode-btn ${active ? 'active' : ''}`}
                                            aria-pressed={active}
                                            onClick={() => setColorMode(mode.id)}
                                        >
                                            {mode.label}
                                        </button>
                                    )
                                })}
                            </div>
                            <div className='fem-color-legend' aria-live='polite'>
                                {colorMode === 'displacement' && (
                                    <>
                                        <div className='fem-legend-bar displacement' aria-hidden='true'/>
                                        <div className='fem-legend-labels'>
                                            <span>Low Bending</span>
                                            <span>
                                                {result ? `Max. ${result.summary.maxDisplacementMm.toFixed(2)} mm` : 'Strong Bending'}
                                            </span>
                                        </div>
                                        <span className='fem-legend-note'>
                                            Blue → Red · Edge lines highlight brick seams
                                        </span>
                                    </>
                                )}
                                {colorMode === 'stress' && (
                                    <>
                                        <div className='fem-legend-bar stress' aria-hidden='true'/>
                                        <div className='fem-legend-labels'>
                                            <span>0 MPa</span>
                                            <span>
                                                {result ? `Max. ${result.summary.maxVonMisesMpa.toFixed(1)} MPa` : 'High Push'}
                                            </span>
                                        </div>
                                        <span className='fem-legend-note'>
                                            Inner push (Von Mises, Blue → Red) · with brick edges
                                        </span>
                                    </>
                                )}
                                {colorMode === 'traffic' && (
                                    <div className='fem-legend-chips'>
                                        <span className='fem-legend-chip'>
                                            <span className='fem-legend-dot green' aria-hidden='true'/>
                                            <span>Strong</span>
                                        </span>
                                        <span className='fem-legend-chip'>
                                            <span className='fem-legend-dot yellow' aria-hidden='true'/>
                                            <span>Close</span>
                                        </span>
                                        <span className='fem-legend-chip'>
                                            <span className='fem-legend-dot red' aria-hidden='true'/>
                                            <span>Too Heavy</span>
                                        </span>
                                    </div>
                                )}
                            </div>
                        </div>

                        <label className='fem-warp-control'>
                            <div className='fem-warp-head'>
                                <span className='fem-warp-title'>
                                    <SearchIcon/>
                                    <span>Bend Magnifier</span>
                                </span>
                                <span className='fem-warp-badge'>{warpScale}×</span>
                            </div>
                            <input
                                id='fem-warp-slider'
                                name='warpScale'
                                type='range'
                                min={0}
                                max={MAX_FEM_WARP_SCALE}
                                step={1}
                                value={warpScale}
                                aria-label='Bend Magnifier'
                                onChange={event => setWarpScale(Number(event.currentTarget.value))}
                            />
                            <span className='fem-warp-sub'>
                                Exaggerates bending so weak spots are easy to spot.
                            </span>
                        </label>

                        <button
                            type='button'
                            className={`button ${wiggleActive ? 'fill purple' : 'stroke purple'} fem-wiggle-btn`}
                            aria-pressed={wiggleActive}
                            disabled={!overlayVisible}
                            onClick={toggleWiggle}
                        >
                            {wiggleActive ? <StopIcon/> : <PlayIcon/>}
                            <span>{wiggleActive ? 'Stop Wiggle' : 'Wiggle Test'}</span>
                        </button>

                        <div className='fem-toggles-row'>
                            <button
                                type='button'
                                className={`button ${ghostMode ? 'fill blue' : 'stroke blue'} fem-toggle-btn`}
                                aria-pressed={ghostMode}
                                onClick={() => setGhostMode(!ghostMode)}
                            >
                                <span>{ghostMode ? 'Ghost View: On' : 'Ghost View'}</span>
                            </button>
                            <button
                                type='button'
                                className={`button ${overlayVisible ? 'stroke gray' : 'fill gray'} fem-toggle-btn`}
                                aria-pressed={!overlayVisible}
                                onClick={() => setOverlayVisible(!overlayVisible)}
                            >
                                {overlayVisible ? <HideIcon/> : <ShowIcon/>}
                                <span>{overlayVisible ? 'Hide Colors' : 'Show Colors'}</span>
                            </button>
                        </div>

                        {status === 'done' && result && feedback && modelSimulations && canCreateSimulation !== false && (
                            <div className='fem-save-box'>
                                {lastSavedItem ? (
                                    <div className='fem-save-saved-row'>
                                        <span className='fem-save-chip'>
                                            {lastSavedItem.source === 'draft' ? 'Saved as local draft' : 'Saved to History'}
                                        </span>
                                        <button
                                            type='button'
                                            className='button stroke blue fem-save-view-btn'
                                            onClick={() => {
                                                setSelectedHistoryId(lastSavedItem.id)
                                                setActiveSubTab('history')
                                            }}
                                        >
                                            <span>View</span>
                                        </button>
                                    </div>
                                ) : (
                                    <>
                                        <div className='fem-save-row'>
                                            <input
                                                type='text'
                                                className='fem-save-input'
                                                maxLength={200}
                                                placeholder={defaultSaveTitle || 'Optional run title…'}
                                                aria-label='Simulation title'
                                                value={saveTitle}
                                                disabled={modelSimulations.isSaving}
                                                onChange={event => {
                                                    modelSimulations.clearErrors()
                                                    setSaveTitle(event.currentTarget.value)
                                                }}
                                            />
                                            <button
                                                type='button'
                                                className='button fill blue fem-save-btn'
                                                disabled={modelSimulations.isSaving}
                                                onClick={() => { void handleSaveRun() }}
                                            >
                                                <SaveIcon/>
                                                <span>{modelSimulations.isSaving ? 'Saving…' : 'Save to History'}</span>
                                            </button>
                                        </div>
                                        {!modelSimulations.canSaveToCloudNow && (
                                            <p className='fem-save-note'>
                                                {hasUnsavedChanges || !versionId || versionId === 'new'
                                                    ? 'Saves as a local draft until you save a version snapshot.'
                                                    : 'Saves as a local draft for this session.'}
                                            </p>
                                        )}
                                        {modelSimulations.saveError && (
                                            <div className='fem-save-error' role='alert'>
                                                {modelSimulations.saveError}
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        )}

                        <div className='fem-verdict-footer'>
                            <button
                                type='button'
                                className='button fill green fem-run-btn'
                                onClick={startSimulation}
                            >
                                <PlayIcon/>
                                <span>Test Again!</span>
                            </button>
                            <button
                                type='button'
                                className='fem-reset-link'
                                onClick={resetSimulation}
                            >
                                Clear test result
                            </button>
                        </div>
                    </div>
                </section>
            )}
        </>
    )

    return (
        <div className='fem-panel'>
            <div className='fem-subnav-bar'>
                <SignatureTabs
                    mode='tabs'
                    variant='segmented'
                    overflow='stretch'
                    size='sm'
                    ariaLabel='Simulation views'
                    idPrefix='fem-subnav'
                    className='fem-subnav'
                    items={subNavItems}
                    activeId={activeSubTab}
                    onChange={id => setActiveSubTab(id as SimulationSubTab)}
                />
            </div>

            <SignatureTabPanel
                tabId='new'
                activeId={activeSubTab}
                idPrefix='fem-subnav'
                className='fem-subpanel'
            >
                <div className='fem-panel-body' ref={panelRef}>
                    {!showResultBannerTop && (
                        <div className='fem-panel-intro'>
                            <p className='fem-intro-text'>
                                Test if your build holds under gravity &amp; top weight. Traffic lights show Green, Yellow, or Red.
                            </p>
                        </div>
                    )}

                    {partCount === 0 ? (
                        <div className='fem-empty-card'>
                            <StabilityTestIcon/>
                            <div>
                                <strong>No bricks yet!</strong>
                                <p>Snap a few bricks together first, then test how strong your build is.</p>
                            </div>
                        </div>
                    ) : (
                        <>
                            {showResultBannerTop && renderActionOrResult()}

                            <section className='fem-section' aria-label='Choose gravity pull'>
                                <h4 className='fem-section-title'>1. How strong is gravity?</h4>
                                <div className='fem-gravity-segmented' role='group' aria-label='Gravity pull strength'>
                                    {GRAVITY_PRESETS.map(option => {
                                        const active = gravityPreset === option.id
                                        return (
                                            <button
                                                key={option.id}
                                                type='button'
                                                className={`fem-gravity-segment ${active ? 'active' : ''}`}
                                                aria-pressed={active}
                                                title={`${option.label} — ${option.subtitle}`}
                                                disabled={isRunning}
                                                onClick={() => setGravityPreset(option.id)}
                                            >
                                                {GRAVITY_SHORT_LABELS[option.id]}
                                            </button>
                                        )
                                    })}
                                </div>
                                <p className='fem-hint-note fem-gravity-hint'>
                                    {activeGravityOption.label} — {activeGravityOption.subtitle}
                                </p>
                            </section>

                    <section className='fem-section' aria-label='Choose top push weight'>
                        <h4 className='fem-section-title'>2. What pushes down on top?</h4>
                        <div className='fem-choice-grid cols-2' role='group' aria-label='Top push weight'>
                            {PUSH_LOAD_PRESETS.map(option => {
                                const active = pushLoadPreset === option.id
                                return (
                                    <button
                                        key={option.id}
                                        type='button'
                                        className={`fem-choice-card fem-load-card ${active ? 'active' : ''}`}
                                        aria-pressed={active}
                                        disabled={isRunning}
                                        onClick={() => setPushLoadPreset(option.id)}
                                    >
                                        <PushLoadBadgeIcon preset={option.id}/>
                                        <div className='fem-choice-copy'>
                                            <span className='fem-choice-label'>{option.label}</span>
                                            <span className='fem-weight-pill'>{option.weightLabel}</span>
                                        </div>
                                    </button>
                                )
                            })}
                        </div>
                    </section>

                    <section className='fem-section' aria-label='Pin bricks in place'>
                        <div className='fem-section-head'>
                            <h4 className='fem-section-title'>3. Pin a brick in place (optional)</h4>
                            {fixedPartIds.length > 0 && (
                                <button
                                    type='button'
                                    className='fem-link-btn'
                                    disabled={isRunning}
                                    onClick={clearFixedParts}
                                >
                                    Unpin all
                                </button>
                            )}
                        </div>
                        <p className='fem-hint-note'>
                            Bottom bricks rest on the ground. Extra pinned bricks:
                        </p>

                        <div className='fem-pin-actions'>
                            {hasSelectedParts && (
                                <button
                                    type='button'
                                    className={`button ${selectedAlreadyFixed ? 'fill blue' : 'stroke blue'} fem-pin-selected-btn`}
                                    disabled={isRunning}
                                    onClick={() => toggleFixedForObjects(selectedObjects)}
                                >
                                    <PinIcon/>
                                    <span>
                                        {selectedAlreadyFixed ? 'Unpin Selected' : 'Pin Selected'}
                                    </span>
                                </button>
                            )}

                            <button
                                type='button'
                                className='fem-picker-toggle'
                                aria-expanded={showPartPicker}
                                disabled={isRunning}
                                onClick={() => setShowPartPicker(prev => !prev)}
                            >
                                <PinIcon/>
                                <span>
                                    {showPartPicker
                                        ? 'Hide brick list'
                                        : `Pick from list (${partCount})`}
                                </span>
                            </button>
                        </div>

                        {fixedPartIds.length > 0 && (
                            <div className='fem-fixed-chips' aria-label='Pinned bricks'>
                                {fixedPartIds.map(id => (
                                    <span
                                        key={id}
                                        className='fem-fixed-chip'
                                        onMouseEnter={() => setHoveredPartId(id)}
                                        onMouseLeave={() => setHoveredPartId(null)}
                                    >
                                        <PinIcon/>
                                        <span>{descriptorById.get(id) ?? id}</span>
                                        <button
                                            type='button'
                                            className='fem-chip-remove'
                                            aria-label={`Unpin ${descriptorById.get(id) ?? id}`}
                                            disabled={isRunning}
                                            onClick={() => toggleFixedPart(id)}
                                        >
                                            <CloseIcon/>
                                        </button>
                                    </span>
                                ))}
                            </div>
                        )}

                        {showPartPicker && (
                            <div className='fem-part-picker' role='group' aria-label='Tap bricks to pin in place'>
                                {descriptors.map(part => {
                                    const isFixed = fixedPartIds.includes(part.id)
                                    return (
                                        <button
                                            key={part.id}
                                            type='button'
                                            className={`fem-part-chip ${isFixed ? 'fixed' : ''}`}
                                            aria-pressed={isFixed}
                                            disabled={isRunning}
                                            onMouseEnter={() => setHoveredPartId(part.id)}
                                            onMouseLeave={() => setHoveredPartId(null)}
                                            onFocus={() => setHoveredPartId(part.id)}
                                            onBlur={() => setHoveredPartId(null)}
                                            onClick={() => {
                                                toggleFixedPart(part.id)
                                                onSelectPartById?.(part.id)
                                            }}
                                        >
                                            <PinIcon/>
                                            <span>{part.label}</span>
                                        </button>
                                    )
                                })}
                            </div>
                        )}
                    </section>

                            {!isRunning && status !== 'done' && !hasStaleResult && (
                                <div className='fem-action-bar'>
                                    <button
                                        type='button'
                                        className='button fill green fem-run-btn'
                                        onClick={startSimulation}
                                    >
                                        <PlayIcon/>
                                        <span>Run Strength Test</span>
                                    </button>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </SignatureTabPanel>

            <SignatureTabPanel
                tabId='history'
                activeId={activeSubTab}
                idPrefix='fem-subnav'
                className='fem-subpanel'
            >
                <div className='fem-panel-body'>
                    {historyContent ?? (modelSimulations ? (
                        selectedHistoryItem ? (
                            <SimulationDetailView
                                item={selectedHistoryItem}
                                versions={versions}
                                currentVersionId={versionId ?? 'new'}
                                currentModelSignature={modelSignature}
                                currentPartCount={partCount}
                                operations={operations}
                                effectiveOperationIndex={effectiveOperationIndex}
                                selectedPartIds={selectedPartIds}
                                partLabels={descriptorById}
                                canCreateSimulation={canCreateSimulation}
                                canComment={canComment}
                                canModerateComments={canModerateComments}
                                currentUserId={currentUserId}
                                isLoadingArtifact={modelSimulations.loadingArtifactId === selectedHistoryItem.id}
                                artifactError={modelSimulations.artifactError}
                                onBack={() => {
                                    modelSimulations.clearErrors()
                                    setSelectedHistoryId(null)
                                }}
                                onApplyOverlay={handleApplyOverlay}
                                onRerun={handleRerunFromHistory}
                                onDelete={handleDeleteFromHistory}
                                onSelectPartById={onSelectPartById}
                                onHoverPartId={setHoveredPartId}
                                onJumpToOperation={handleJumpToOperation}
                                onOpenSnapshot={onOpenSnapshot}
                            />
                        ) : (
                            <SimulationHistoryList
                                simulations={modelSimulations.simulations}
                                versions={versions}
                                currentVersionId={versionId ?? 'new'}
                                currentModelSignature={modelSignature}
                                selectedSimulationId={selectedHistoryId}
                                onSelectSimulation={item => {
                                    modelSimulations.clearErrors()
                                    setSelectedHistoryId(item.id)
                                }}
                                onGoToNewRun={() => setActiveSubTab('new')}
                            />
                        )
                    ) : (
                        <SignatureSidebarEmpty
                            className='fem-history-empty'
                            icon={<StabilityTestIcon/>}
                            title='No saved simulations yet'
                            description='Run a strength test and save it to compare builds over time.'
                            action={
                                <button
                                    type='button'
                                    className='button fill green fem-history-empty-cta'
                                    onClick={() => setActiveSubTab('new')}
                                >
                                    <PlayIcon/>
                                    <span>Go to New Run</span>
                                </button>
                            }
                        />
                    ))}
                </div>
            </SignatureTabPanel>
        </div>
    )
}

export function buildFemEditorSlotBundle(
    bridge: FemEditorSlotBridge,
    simulation: UseFemSimulationResult,
    modelSimulations?: UseModelSimulationsResult
): EditorSlotBundle {
    const statusLevel = simulation.status === 'done' && simulation.feedback
        ? simulation.feedback.level
        : undefined
    const selectedIds = simulation.resolveObjectPartIds(bridge.selection.parts)
    const isSelectionPinned = selectedIds.length > 0 && simulation.areObjectsFixed(bridge.selection.parts)

    let hoveredPaths: string[] | undefined
    if (simulation.hoveredPartId && bridge.model) {
        const directPaths = collectObjectPathsByIds(bridge.model, [simulation.hoveredPartId])
        if (directPaths.length > 0) {
            hoveredPaths = directPaths
        } else {
            const stripped = simulation.hoveredPartId.split('#')[0]
            const leafCandidate = stripped.includes('/') ? stripped.split('/').pop() || stripped : stripped
            const fallbackIds = Array.from(new Set([stripped, leafCandidate].filter(Boolean)))
            const fallbackPaths = fallbackIds.length > 0
                ? collectObjectPathsByIds(bridge.model, fallbackIds)
                : []
            hoveredPaths = fallbackPaths.length > 0 ? fallbackPaths : undefined
        }
    }

    return {
        extraHistoryTabs: [
            {
                id: FEM_SIMULATION_TAB_ID,
                label: 'Simulations',
                icon: <StabilityTestIcon/>,
                badge: statusLevel === 'red' ? '!' : statusLevel === 'yellow' ? '•' : statusLevel === 'green' ? '✓' : undefined,
                render: () => (
                    <SimulationPanel
                        simulation={simulation}
                        selectedObjects={bridge.selection.parts}
                        onSelectPartById={bridge.selectPartById}
                        productId={bridge.productId}
                        versionId={bridge.versionId}
                        versions={bridge.versions}
                        operations={bridge.operations}
                        effectiveOperationIndex={bridge.effectiveOperationIndex}
                        hasUnsavedChanges={bridge.hasUnsavedChanges}
                        canCreateSimulation={bridge.canCreateSimulation}
                        canComment={bridge.canComment}
                        canModerateComments={bridge.canModerateComments}
                        currentUserId={bridge.currentUserId}
                        onSelectOperation={bridge.onSelectOperation}
                        onOpenSnapshot={bridge.onOpenSnapshot}
                        modelSimulations={modelSimulations}
                        requestedSimulation={bridge.requestedSimulation}
                        historyCount={modelSimulations?.simulations.length ?? 0}
                    />
                )
            }
        ],
        simulations: modelSimulations?.simulations,
        onVersionSaved: modelSimulations
            ? async (savedVersion: VersionRead) => {
                await modelSimulations.commitDraftsToVersion(savedVersion.versionId)
            }
            : undefined,
        extraSelectionActions: selectedIds.length > 0 ? (
            <ToolbarButton
                label={isSelectionPinned ? 'Pinned ✓' : 'Pin Brick'}
                icon={<PinIcon/>}
                active={isSelectionPinned}
                activeTone='compare'
                pressed={isSelectionPinned}
                className='fem-selection-pin-btn'
                title={isSelectionPinned ? 'Unpin brick for strength test' : 'Pin brick in place for strength test'}
                ariaLabel={isSelectionPinned ? 'Pinned ✓' : 'Pin Brick'}
                onClick={() => simulation.toggleFixedForObjects(bridge.selection.parts)}
            />
        ) : undefined,
        highlightedPaths: hoveredPaths,
        onPrepareSave: simulation.prepareSave,
        onDisposeOverlay: () => simulation.disposeActiveOverlay(bridge.model)
    }
}
