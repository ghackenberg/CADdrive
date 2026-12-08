import * as React from 'react'

import { Group, Object3D } from 'three'

import { UvrConstraintViolation } from 'productboard-ldraw'

import {
    NamedVariantOptionItem,
    NamedVariantSelect
} from './NamedVariantSelect'
import { CloseIcon, InfoIcon } from '../icons/EditorIcons'
import {
    ModelGraph,
    ModelGraphCollapseCommand,
    ModelGraphNodeCollapseChange,
    ModelGraphRowDecoration,
    ModelGraphRowDecorationContext
} from '../widgets/ModelGraph'

import LoadIcon from '/src/images/load.png'

export interface CompareModelTreeHeaderProps {
    versionLabel: string
    hasOptions: boolean
    bothHaveOptions: boolean
    linked: boolean
    variants: ReadonlyArray<NamedVariantOptionItem>
    selectedVariantId: string | null
    onSelectVariant?: (variantId: string) => void
    syncNotice?: string | null
    resetNotice?: string | null
    onDismissResetNotice?: () => void
}

export interface CompareModelTreeBodyProps {
    versionLabel: string
    treeModel?: Group
    loading?: boolean
    hasOptions: boolean
    selectedTreePaths?: string[]
    initialExpandedPaths?: string[]
    visiblePaths?: ReadonlySet<string>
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
    hasOptions,
    bothHaveOptions,
    linked,
    variants,
    selectedVariantId,
    onSelectVariant,
    syncNotice,
    resetNotice,
    onDismissResetNotice
}) => {
    const showUnlinkedHint = bothHaveOptions && !linked
    if (!hasOptions && !showUnlinkedHint && !syncNotice && !resetNotice) {
        return null
    }

    return (
        <div className='compare-tree-header'>
            {hasOptions && (
                <NamedVariantSelect
                    classPrefix='compare-tree-variants'
                    variants={variants}
                    selectedVariantId={selectedVariantId}
                    onSelectVariant={onSelectVariant}
                    ariaLabel={`${versionLabel} variant`}
                    regionAriaLabel={`${versionLabel} variants`}
                />
            )}

            {showUnlinkedHint && (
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
    loading,
    hasOptions,
    selectedTreePaths,
    initialExpandedPaths,
    visiblePaths,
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
}) => {
    const isLoading = Boolean(loading) || !treeModel

    return (
        <div className='compare-tree-sidebar-body'>
            <div
                ref={scrollRef}
                className={`compare-tree-scroll${isLoading ? ' is-loading' : ''}`}
                aria-hidden={isLoading ? true : undefined}
                onScroll={onScroll}
            >
                {treeModel ? (
                    <ModelGraph
                        model={treeModel}
                        readOnly={true}
                        selected={selectedTreePaths}
                        initialExpandedPaths={initialExpandedPaths}
                        visiblePaths={visiblePaths}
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
                ) : null}
            </div>
            {isLoading && (
                <div className='compare-tree-loading' role='status' aria-live='polite'>
                    <img src={LoadIcon} className='icon medium animation spin app-mono-icon' alt=''/>
                    <span>{!treeModel ? 'Loading model…' : 'Loading variant…'}</span>
                </div>
            )}
        </div>
    )
}

export const CompareModelTreePanel: React.FC<CompareModelTreePanelProps> = ({
    versionLabel,
    hasOptions,
    bothHaveOptions,
    linked,
    variants,
    selectedVariantId,
    onSelectVariant,
    syncNotice,
    resetNotice,
    onDismissResetNotice,
    treeModel,
    loading,
    selectedTreePaths,
    initialExpandedPaths,
    visiblePaths,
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
            hasOptions={hasOptions}
            bothHaveOptions={bothHaveOptions}
            linked={linked}
            variants={variants}
            selectedVariantId={selectedVariantId}
            onSelectVariant={onSelectVariant}
            syncNotice={syncNotice}
            resetNotice={resetNotice}
            onDismissResetNotice={onDismissResetNotice}
        />
        <CompareModelTreeBody
            versionLabel={versionLabel}
            treeModel={treeModel}
            loading={loading}
            hasOptions={hasOptions}
            selectedTreePaths={selectedTreePaths}
            initialExpandedPaths={initialExpandedPaths}
            visiblePaths={visiblePaths}
            rowDecorator={rowDecorator}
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
