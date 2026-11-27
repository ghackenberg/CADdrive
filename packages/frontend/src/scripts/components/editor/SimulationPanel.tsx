import * as React from 'react'

import { Object3D } from 'three'

import { MAX_FEM_WARP_SCALE } from '../../functions/femOverlay'
import {
    FEM_COLOR_MODES,
    GRAVITY_PRESETS,
    GravityPreset,
    PUSH_LOAD_PRESETS,
    PushLoadPreset,
    UseFemSimulationResult
} from '../../hooks/useFemSimulation'
import {
    CloseIcon,
    HideIcon,
    PinIcon,
    PlayIcon,
    SearchIcon,
    ShowIcon,
    StabilityTestIcon,
    StopIcon
} from '../icons/EditorIcons'
import type { EditorSlotBridge, EditorSlotBundle } from '../views/ProductVersionEditor'

export const FEM_SIMULATION_TAB_ID = 'simulation'

export interface SimulationPanelProps {
    simulation: UseFemSimulationResult
    selectedObjects: Object3D[]
    onSelectPartById?: (partId: string) => void
}

function GravityBadgeIcon({ preset }: { preset: GravityPreset }) {
    if (preset === 'normal') {
        return (
            <svg className='fem-choice-svg' viewBox='0 0 32 32' aria-hidden='true'>
                <circle cx='16' cy='16' r='11' fill='#dbeafe' stroke='#2563eb' strokeWidth='2'/>
                <path d='M10 14c2-3 5-3 7-1s4 1 6-1' fill='none' stroke='#16a34a' strokeWidth='2.2' strokeLinecap='round'/>
                <path d='M11 20c2 1 5 2 8 0' fill='none' stroke='#16a34a' strokeWidth='2.2' strokeLinecap='round'/>
            </svg>
        )
    }
    if (preset === 'heavy') {
        return (
            <svg className='fem-choice-svg' viewBox='0 0 32 32' aria-hidden='true'>
                <path d='M12 10a4 4 0 0 1 8 0' fill='none' stroke='#475569' strokeWidth='2.5' strokeLinecap='round'/>
                <path d='M8 12h16l2 14H6z' fill='#fde68a' stroke='#d97706' strokeWidth='2' strokeLinejoin='round'/>
                <path d='M16 15v7M13 19l3 3 3-3' fill='none' stroke='#b45309' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'/>
            </svg>
        )
    }
    return (
        <svg className='fem-choice-svg' viewBox='0 0 32 32' aria-hidden='true'>
            <path d='M7 13h18l3 14H4z' fill='#fecaca' stroke='#dc2626' strokeWidth='2' strokeLinejoin='round'/>
            <path d='M12 13V9a4 4 0 0 1 8 0v4' fill='none' stroke='#991b1b' strokeWidth='2.2'/>
            <path d='M16 16v7M12.5 20l3.5 3.5L19.5 20' fill='none' stroke='#b91c1c' strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round'/>
        </svg>
    )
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
    onSelectPartById
}) => {
    const [showPartPicker, setShowPartPicker] = React.useState(false)
    const panelRef = React.useRef<HTMLDivElement>(null)

    const {
        descriptors,
        partCount,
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
        colorMode,
        setColorMode,
        status,
        progressPct,
        progressMessage,
        result,
        feedback,
        errorMessage,
        startSimulation,
        stopSimulation,
        resetSimulation
    } = simulation

    React.useEffect(() => {
        if ((status === 'running' || status === 'done' || status === 'error') && panelRef.current) {
            panelRef.current.scrollTo?.({ top: 0, behavior: 'smooth' })
        }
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

    const showResultBannerTop = status === 'running' || status === 'error' || (status === 'done' && Boolean(feedback))

    const renderActionOrResult = () => (
        <>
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
                        <span>Stopp</span>
                    </button>
                </div>
            )}

            {status === 'done' && feedback && (
                <section className={`fem-verdict level-${feedback.level}`} aria-label='Ergebnis des Tests'>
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

                    <div className='fem-overlay-controls'>
                        <div className='fem-color-mode-control'>
                            <div className='fem-color-mode-head'>
                                <span className='fem-color-mode-title'>Farbansicht</span>
                                <span className='fem-color-mode-active'>
                                    {FEM_COLOR_MODES.find(mode => mode.id === colorMode)?.label ?? 'Verformung'}
                                </span>
                            </div>
                            <div className='fem-color-mode-group' role='group' aria-label='Farbmodus wählen'>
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
                                            <span>Wenig Biegung</span>
                                            <span>
                                                {result ? `Max. ${result.summary.maxDisplacementMm.toFixed(2)} mm` : 'Starke Biegung'}
                                            </span>
                                        </div>
                                        <span className='fem-legend-note'>
                                            Dunkelblau → Dunkelrot · Kantenlinien zeigen Steine &amp; Knicke
                                        </span>
                                    </>
                                )}
                                {colorMode === 'stress' && (
                                    <>
                                        <div className='fem-legend-bar stress' aria-hidden='true'/>
                                        <div className='fem-legend-labels'>
                                            <span>0 MPa</span>
                                            <span>
                                                {result ? `Max. ${result.summary.maxVonMisesMpa.toFixed(1)} MPa` : 'Hohe Spannung'}
                                            </span>
                                        </div>
                                        <span className='fem-legend-note'>
                                            Von-Mises-Spannung (Dunkelblau → Dunkelrot) · mit Kantenlinien
                                        </span>
                                    </>
                                )}
                                {colorMode === 'traffic' && (
                                    <div className='fem-legend-chips'>
                                        <span className='fem-legend-chip'>
                                            <span className='fem-legend-dot green' aria-hidden='true'/>
                                            <span>Stabil</span>
                                        </span>
                                        <span className='fem-legend-chip'>
                                            <span className='fem-legend-dot yellow' aria-hidden='true'/>
                                            <span>Knapp</span>
                                        </span>
                                        <span className='fem-legend-chip'>
                                            <span className='fem-legend-dot red' aria-hidden='true'/>
                                            <span>Überlastet</span>
                                        </span>
                                    </div>
                                )}
                            </div>
                        </div>

                        <label className='fem-warp-control'>
                            <div className='fem-warp-head'>
                                <span className='fem-warp-title'>
                                    <SearchIcon/>
                                    <span>Biege-Lupe</span>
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
                                aria-label='Biege-Lupe'
                                onChange={event => setWarpScale(Number(event.currentTarget.value))}
                            />
                            <span className='fem-warp-sub'>
                                Zeigt die Biegung stärker, damit du jede Stelle gut erkennst.
                            </span>
                        </label>

                        <div className='fem-toggles-row'>
                            <button
                                type='button'
                                className={`button ${ghostMode ? 'fill blue' : 'stroke blue'} fem-toggle-btn`}
                                aria-pressed={ghostMode}
                                onClick={() => setGhostMode(!ghostMode)}
                            >
                                <span>{ghostMode ? 'Geister-Ansicht: An' : 'Geister-Ansicht'}</span>
                            </button>
                            <button
                                type='button'
                                className={`button ${overlayVisible ? 'stroke gray' : 'fill gray'} fem-toggle-btn`}
                                aria-pressed={!overlayVisible}
                                onClick={() => setOverlayVisible(!overlayVisible)}
                            >
                                {overlayVisible ? <HideIcon/> : <ShowIcon/>}
                                <span>{overlayVisible ? 'Farben ausblenden' : 'Farben zeigen'}</span>
                            </button>
                        </div>

                        <div className='fem-verdict-footer'>
                            <button
                                type='button'
                                className='button fill green fem-run-btn'
                                onClick={startSimulation}
                            >
                                <PlayIcon/>
                                <span>Nochmal testen!</span>
                            </button>
                            <button
                                type='button'
                                className='fem-reset-link'
                                onClick={resetSimulation}
                            >
                                Ergebnis zurücksetzen
                            </button>
                        </div>
                    </div>
                </section>
            )}
        </>
    )

    return (
        <div className='fem-panel' ref={panelRef}>
            {!showResultBannerTop && (
                <div className='fem-panel-intro'>
                    <p className='fem-intro-text'>
                        Schau nach, ob dein Bauwerk hält! Die Ampel zeigt dir Grün, Gelb oder Rot.
                    </p>
                </div>
            )}

            {partCount === 0 ? (
                <div className='fem-empty-card'>
                    <StabilityTestIcon/>
                    <div>
                        <strong>Noch keine Steine da!</strong>
                        <p>Setze zuerst ein paar Bausteine zusammen, dann können wir ihre Stabilität testen.</p>
                    </div>
                </div>
            ) : (
                <>
                    {showResultBannerTop && renderActionOrResult()}

                    <section className='fem-section' aria-label='Schwerkraft wählen'>
                        <h4 className='fem-section-title'>1. Wie stark zieht die Schwerkraft?</h4>
                        <div className='fem-choice-grid cols-3'>
                            {GRAVITY_PRESETS.map(option => {
                                const active = gravityPreset === option.id
                                return (
                                    <button
                                        key={option.id}
                                        type='button'
                                        className={`fem-choice-card ${active ? 'active' : ''}`}
                                        aria-pressed={active}
                                        disabled={isRunning}
                                        onClick={() => setGravityPreset(option.id)}
                                    >
                                        <GravityBadgeIcon preset={option.id}/>
                                        <span className='fem-choice-label'>{option.label}</span>
                                        <span className='fem-choice-sub'>{option.subtitle}</span>
                                    </button>
                                )
                            })}
                        </div>
                    </section>

                    <section className='fem-section' aria-label='Gewicht zum Draufdrücken wählen'>
                        <h4 className='fem-section-title'>2. Was drückt von oben drauf?</h4>
                        <div className='fem-choice-grid cols-2'>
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

                    <section className='fem-section' aria-label='Steine festhalten'>
                        <div className='fem-section-head'>
                            <h4 className='fem-section-title'>3. Stein festhalten (optional)</h4>
                            {fixedPartIds.length > 0 && (
                                <button
                                    type='button'
                                    className='fem-link-btn'
                                    disabled={isRunning}
                                    onClick={clearFixedParts}
                                >
                                    Alle loslassen
                                </button>
                            )}
                        </div>
                        <p className='fem-hint-note'>
                            Unterste Steine stehen fest am Boden. Extra festhalten:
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
                                        {selectedAlreadyFixed
                                            ? (selectedPartIds.length === 1 ? 'Auswahl loslassen' : 'Auswahl loslassen')
                                            : (selectedPartIds.length === 1 ? 'Auswahl festhalten' : 'Auswahl festhalten')}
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
                                        ? 'Steinliste zuklappen'
                                        : `Aus Liste wählen (${partCount})`}
                                </span>
                            </button>
                        </div>

                        {fixedPartIds.length > 0 && (
                            <div className='fem-fixed-chips' aria-label='Festgehaltene Steine'>
                                {fixedPartIds.map(id => (
                                    <span key={id} className='fem-fixed-chip'>
                                        <PinIcon/>
                                        <span>{descriptorById.get(id) ?? id}</span>
                                        <button
                                            type='button'
                                            className='fem-chip-remove'
                                            aria-label={`${descriptorById.get(id) ?? id} loslassen`}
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
                            <div className='fem-part-picker' role='group' aria-label='Steine zum Festhalten antippen'>
                                {descriptors.map(part => {
                                    const isFixed = fixedPartIds.includes(part.id)
                                    return (
                                        <button
                                            key={part.id}
                                            type='button'
                                            className={`fem-part-chip ${isFixed ? 'fixed' : ''}`}
                                            aria-pressed={isFixed}
                                            disabled={isRunning}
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

                    {!isRunning && status !== 'done' && (
                        <div className='fem-action-bar'>
                            <button
                                type='button'
                                className='button fill green fem-run-btn'
                                onClick={startSimulation}
                            >
                                <PlayIcon/>
                                <span>Los geht&apos;s!</span>
                            </button>
                        </div>
                    )}
                </>
            )}
        </div>
    )
}

export function buildFemEditorSlotBundle(
    bridge: EditorSlotBridge,
    simulation: UseFemSimulationResult
): EditorSlotBundle {
    const isOpen = bridge.activeInspectorTab === FEM_SIMULATION_TAB_ID
    const statusLevel = simulation.status === 'done' && simulation.feedback
        ? simulation.feedback.level
        : undefined
    const selectedIds = simulation.resolveObjectPartIds(bridge.selection.parts)
    const isSelectionPinned = selectedIds.length > 0 && simulation.areObjectsFixed(bridge.selection.parts)

    return {
        extraHistoryTabs: [
            {
                id: FEM_SIMULATION_TAB_ID,
                label: 'Stabilität',
                icon: <StabilityTestIcon/>,
                badge: statusLevel === 'red' ? '!' : statusLevel === 'yellow' ? '•' : statusLevel === 'green' ? '✓' : undefined,
                render: () => (
                    <SimulationPanel
                        simulation={simulation}
                        selectedObjects={bridge.selection.parts}
                        onSelectPartById={bridge.selectPartById}
                    />
                )
            }
        ],
        extraToolbarActions: (
            <button
                type='button'
                className={`button ${isOpen ? 'fill blue' : 'fill white'} editor-icon-btn fem-toolbar-btn`}
                title='Stabilität testen'
                aria-label='Stabilität testen'
                aria-pressed={isOpen}
                onClick={() => bridge.toggleInspectorTab(FEM_SIMULATION_TAB_ID)}
            >
                <StabilityTestIcon/>
                <span className='editor-btn-label'>Stabilität testen</span>
                {statusLevel && (
                    <span className={`fem-toolbar-dot level-${statusLevel}`} aria-hidden='true'/>
                )}
            </button>
        ),
        extraSelectionActions: selectedIds.length > 0 ? (
            <button
                type='button'
                className={`button ${isSelectionPinned ? 'fill blue' : 'stroke blue'} fem-selection-pin-btn`}
                title={isSelectionPinned ? 'Stein für Stabilitätstest loslassen' : 'Stein für Stabilitätstest festhalten'}
                aria-pressed={isSelectionPinned}
                onClick={() => simulation.toggleFixedForObjects(bridge.selection.parts)}
            >
                <PinIcon/>
                <span>{isSelectionPinned ? 'Festgehalten ✓' : 'Festhalten'}</span>
            </button>
        ) : undefined,
        onPrepareSave: simulation.prepareSave,
        onDisposeOverlay: () => simulation.disposeActiveOverlay(bridge.model)
    }
}
