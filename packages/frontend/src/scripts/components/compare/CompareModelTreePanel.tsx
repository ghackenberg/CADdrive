import * as React from 'react'

import { Group, Object3D } from 'three'

import { UvrConstraintViolation } from 'productboard-ldraw'

import {
    NamedVariantOptionItem,
    NamedVariantSelect,
    NamedVariantViewModeId,
    NamedVariantViewModeOption
} from './NamedVariantSelect'
import { CloseIcon, InfoIcon, TreeIcon } from '../icons/EditorIcons'
import { SignatureSidebarEmpty } from '../layout/SignatureSidebar'
import {
    ModelGraph,
    ModelGraphCollapseCommand,
    ModelGraphNodeCollapseChange,
    ModelGraphRowDecoration,
    ModelGraphRowDecorationContext
} from '../widgets/ModelGraph'

export const COMPARE_VIEW_MODES: ReadonlyArray<NamedVariantViewModeOption> = [
    { id: 'changes-first', label: 'Highlight changes' },
    { id: 'all', label: 'All parts' },
    { id: 'collage', label: 'All variants side by side' }
]

export interface CompareTreeDiffSummary {
    onlyHere: number
    changed: number
    hiddenInOtherOptions: number
}

export interface CompareModelTreeHeaderProps {
    versionLabel: string
    otherVersionLabel: string
    hasOptions: boolean
    bothHaveOptions: boolean
    linked: boolean
    variants: ReadonlyArray<NamedVariantOptionItem>
    selectedVariantId: string | null
    activeViewMode: NamedVariantViewModeId | null
    onSelectVariant?: (variantId: string) => void
    onSelectViewMode?: (mode: NamedVariantViewModeId) => void
    diffSummary: CompareTreeDiffSummary
    isLoadingModels?: boolean
    isCollageMode?: boolean
    onStepNextDiff?: () => void
    onRevealHiddenChange?: () => void
    syncNotice?: string | null
    resetNotice?: string | null
    onDismissResetNotice?: () => void
}

export interface CompareModelTreeBodyProps {
    versionLabel: string
    treeModel?: Group
    hasOptions: boolean
    selectedTreePaths?: string[]
    initialExpandedPaths?: string[]
    visiblePaths?: ReadonlySet<string>
    emptyFilteredMessage?: string
    rowDecorator?: (ctx: ModelGraphRowDecorationContext) => ModelGraphRowDecoration | undefined
    uvrVariantSelectionDisabledReason?: string
    selectedFeatureIds?: string[]
    activeFeatureIds?: string[]
    onToggleFeature?: (featureId: string) => void
    onActivateFeatures?: (featureIds: readonly string[]) => void
    constraintViolations?: UvrConstraintViolation[]
    onTreeObjectClick?: (object: Object3D) => void
    scrollRef?: React.Ref<HTMLDivElement>
    onScroll?: React.UIEventHandler<HTMLDivElement>
    onToggleNodeCollapse?: (change: ModelGraphNodeCollapseChange) => void
    externalCollapseCommand?: ModelGraphCollapseCommand | null
}

export interface CompareModelTreePanelProps extends CompareModelTreeHeaderProps, CompareModelTreeBodyProps {}

export const CompareModelTreeHeader: React.FC<CompareModelTreeHeaderProps> = ({
    versionLabel,
    otherVersionLabel,
    hasOptions,
    bothHaveOptions,
    linked,
    variants,
    selectedVariantId,
    activeViewMode,
    onSelectVariant,
    onSelectViewMode,
    diffSummary,
    isLoadingModels = false,
    isCollageMode = false,
    onStepNextDiff,
    onRevealHiddenChange,
    syncNotice,
    resetNotice,
    onDismissResetNotice
}) => {
    const hasVisibleDiffs = diffSummary.onlyHere > 0 || diffSummary.changed > 0
    const diffCountText = [
        diffSummary.onlyHere > 0 ? `${diffSummary.onlyHere} only here` : '',
        diffSummary.changed > 0 ? `${diffSummary.changed} changed` : ''
    ].filter(Boolean).join(' · ')

    let summaryContent: React.ReactNode
    if (isCollageMode) {
        summaryContent = <span>Overview of all variants — differences are shown per variant</span>
    } else if (isLoadingModels) {
        summaryContent = <span>Comparing…</span>
    } else if (hasVisibleDiffs) {
        summaryContent = (
            <>
                <span>{diffCountText}</span>
                <button
                    type='button'
                    className='compare-tree-next-btn'
                    onClick={onStepNextDiff}
                >
                    Next ›
                </button>
            </>
        )
    } else if (diffSummary.hiddenInOtherOptions > 0) {
        summaryContent = (
            <>
                <span>{`No differences in this selection · ${diffSummary.hiddenInOtherOptions} in other options`}</span>
                <button
                    type='button'
                    className='compare-tree-show-hidden-btn'
                    onClick={onRevealHiddenChange}
                >
                    Show
                </button>
            </>
        )
    } else {
        summaryContent = <span>{`Same as ${otherVersionLabel}`}</span>
    }

    return (
        <div className='compare-tree-header'>
            {hasOptions && (
                <NamedVariantSelect
                    classPrefix='compare-tree-variants'
                    variants={variants}
                    selectedVariantId={selectedVariantId}
                    onSelectVariant={onSelectVariant}
                    viewModes={COMPARE_VIEW_MODES}
                    activeViewMode={activeViewMode}
                    onSelectViewMode={onSelectViewMode}
                    ariaLabel={`${versionLabel} variant or view`}
                    regionAriaLabel={`${versionLabel} variants`}
                />
            )}

            <div className='compare-tree-diff-summary'>
                {summaryContent}
            </div>

            {bothHaveOptions && !linked && (
                <div className='compare-tree-unlinked-hint'>Choices not linked</div>
            )}

            {syncNotice && (
                <div className='compare-sync-notice' role='status' aria-live='polite'>
                    {syncNotice}
                </div>
            )}

            {resetNotice && (
                <div className='compare-options-reset-banner' role='status' aria-live='polite'>
                    <InfoIcon/>
                    <span className='compare-options-reset-text'>{resetNotice}</span>
                    <button
                        type='button'
                        className='compare-options-reset-dismiss'
                        aria-label='Dismiss notice'
                        onClick={() => onDismissResetNotice?.()}
                    >
                        <CloseIcon/>
                    </button>
                </div>
            )}
        </div>
    )
}

export const CompareModelTreeBody: React.FC<CompareModelTreeBodyProps> = ({
    versionLabel,
    treeModel,
    hasOptions,
    selectedTreePaths,
    initialExpandedPaths,
    visiblePaths,
    emptyFilteredMessage,
    rowDecorator,
    uvrVariantSelectionDisabledReason,
    selectedFeatureIds,
    activeFeatureIds,
    onToggleFeature,
    onActivateFeatures,
    constraintViolations,
    onTreeObjectClick,
    scrollRef,
    onScroll,
    onToggleNodeCollapse,
    externalCollapseCommand
}) => (
    <div className='compare-tree-sidebar-body'>
        <div
            ref={scrollRef}
            className='compare-tree-scroll'
            onScroll={onScroll}
        >
            {!treeModel ? (
                <SignatureSidebarEmpty icon={<TreeIcon/>} title='Loading model…'/>
            ) : (
                <ModelGraph
                    model={treeModel}
                    readOnly={true}
                    selected={selectedTreePaths}
                    initialExpandedPaths={initialExpandedPaths}
                    visiblePaths={visiblePaths}
                    emptyFilteredMessage={emptyFilteredMessage}
                    treeAriaLabel={`Model tree ${versionLabel}`}
                    rowDecorator={rowDecorator}
                    uvrVariantSelectionEnabled={hasOptions}
                    uvrVariantSelectionDisabledReason={uvrVariantSelectionDisabledReason}
                    selectedFeatureIds={hasOptions ? selectedFeatureIds : undefined}
                    activeFeatureIds={hasOptions ? activeFeatureIds : undefined}
                    onToggleFeatureSelection={hasOptions ? onToggleFeature : undefined}
                    onActivateFeatureSelection={hasOptions ? onActivateFeatures : undefined}
                    constraintViolations={constraintViolations}
                    click={onTreeObjectClick}
                    onToggleNodeCollapse={onToggleNodeCollapse}
                    externalCollapseCommand={externalCollapseCommand}
                />
            )}
        </div>
    </div>
)

export const CompareModelTreePanel: React.FC<CompareModelTreePanelProps> = ({
    versionLabel,
    otherVersionLabel,
    hasOptions,
    bothHaveOptions,
    linked,
    variants,
    selectedVariantId,
    activeViewMode,
    onSelectVariant,
    onSelectViewMode,
    diffSummary,
    isLoadingModels,
    isCollageMode,
    onStepNextDiff,
    onRevealHiddenChange,
    syncNotice,
    resetNotice,
    onDismissResetNotice,
    treeModel,
    selectedTreePaths,
    initialExpandedPaths,
    visiblePaths,
    emptyFilteredMessage,
    rowDecorator,
    uvrVariantSelectionDisabledReason,
    selectedFeatureIds,
    activeFeatureIds,
    onToggleFeature,
    onActivateFeatures,
    constraintViolations,
    onTreeObjectClick,
    scrollRef,
    onScroll,
    onToggleNodeCollapse,
    externalCollapseCommand
}) => (
    <div className='compare-tree-panel'>
        <CompareModelTreeHeader
            versionLabel={versionLabel}
            otherVersionLabel={otherVersionLabel}
            hasOptions={hasOptions}
            bothHaveOptions={bothHaveOptions}
            linked={linked}
            variants={variants}
            selectedVariantId={selectedVariantId}
            activeViewMode={activeViewMode}
            onSelectVariant={onSelectVariant}
            onSelectViewMode={onSelectViewMode}
            diffSummary={diffSummary}
            isLoadingModels={isLoadingModels}
            isCollageMode={isCollageMode}
            onStepNextDiff={onStepNextDiff}
            onRevealHiddenChange={onRevealHiddenChange}
            syncNotice={syncNotice}
            resetNotice={resetNotice}
            onDismissResetNotice={onDismissResetNotice}
        />
        <CompareModelTreeBody
            versionLabel={versionLabel}
            treeModel={treeModel}
            hasOptions={Boolean(hasOptions && !isCollageMode)}
            selectedTreePaths={selectedTreePaths}
            initialExpandedPaths={initialExpandedPaths}
            visiblePaths={isCollageMode ? undefined : visiblePaths}
            emptyFilteredMessage={isCollageMode ? undefined : emptyFilteredMessage}
            rowDecorator={isCollageMode ? undefined : rowDecorator}
            uvrVariantSelectionDisabledReason={uvrVariantSelectionDisabledReason}
            selectedFeatureIds={selectedFeatureIds}
            activeFeatureIds={activeFeatureIds}
            onToggleFeature={onToggleFeature}
            onActivateFeatures={onActivateFeatures}
            constraintViolations={constraintViolations}
            onTreeObjectClick={onTreeObjectClick}
            scrollRef={scrollRef}
            onScroll={onScroll}
            onToggleNodeCollapse={onToggleNodeCollapse}
            externalCollapseCommand={externalCollapseCommand}
        />
    </div>
)
