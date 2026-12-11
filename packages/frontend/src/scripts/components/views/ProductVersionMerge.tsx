import * as React from 'react'
import { useLocation, useParams } from 'react-router'

import { VersionRead } from 'productboard-common'

import { LoadingView } from './Loading'
import {
    MergeColorMode,
    MergePeekKey,
    MergeViewportParams,
    ProductVersionMergeContent,
    ProductVersionMergeContentProps
} from './ProductVersionMergeContent'
import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import { resolveMergeUrlSelection } from '../../functions/mergeHelpers'
import { CompareDiffPartRole } from '../../functions/modelTreeDiff'
import { SemVerBump } from '../../functions/semver'
import { useAsyncHistory } from '../../hooks/history'
import { useVersions } from '../../hooks/list'
import { useMergeSession } from '../../hooks/useMergeSession'
import { EditorSaveModal } from '../editor/EditorSaveModal'
import { useCompactLayout } from '../layout/BorderLayout'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { ModelView3D } from '../widgets/ModelView3D'

export {
    MergeColorMode,
    MergePeekKey,
    MergeViewportParams,
    ProductVersionMergeContent,
    ProductVersionMergeContentProps
}

const EMPTY_PATHS: string[] = []
const NO_ROLES: Record<string, CompareDiffPartRole> = {}

export const ProductVersionMergeView: React.FC = () => {
    const { search } = useLocation()
    const { productId, versionId } = useParams<{ productId: string; versionId: string }>()
    const { goBack, push, replace } = useAsyncHistory()
    const isCompact = useCompactLayout()

    const initialShowAllSteps = React.useMemo(
        () => new URLSearchParams(search).get('guided') === '0',
        [search]
    )

    const versions = useVersions(productId)
    const { setContextVersion } = React.useContext(VersionContext)
    const { contextUser } = React.useContext(UserContext)

    const viewRef = React.useRef<ModelView3D>(null)

    const urlSelection = React.useMemo(
        () => resolveMergeUrlSelection(versionId, versions),
        [versionId, versions]
    )

    const [saveOpen, setSaveOpen] = React.useState<boolean>(false)
    const [confirmLeaveOpen, setConfirmLeaveOpen] = React.useState<boolean>(false)
    const [targetPickerOpen, setTargetPickerOpen] = React.useState<boolean>(false)
    const [bump, setBump] = React.useState<SemVerBump>('minor')
    const [description, setDescription] = React.useState<string>('')

    React.useEffect(() => {
        setTargetPickerOpen(false)
    }, [versionId, urlSelection.valid])

    const handleSaved = React.useCallback(async (newVersion: VersionRead) => {
        setContextVersion(newVersion)
        await goBack()
    }, [setContextVersion, goBack])

    const session = useMergeSession({
        productId,
        versions,
        urlSelection,
        versionId,
        bump,
        blocked: saveOpen || confirmLeaveOpen,
        contextUser,
        onSaved: handleSaved
    })

    const { modelLoadVersion, sceneTick, clearSaveError, confirmSave } = session

    const navigateAway = React.useCallback(() => {
        if (typeof window !== 'undefined' && window.history.length <= 1) {
            void push(`/products/${productId}/versions`)
            return
        }
        void goBack()
    }, [push, goBack, productId])

    const handleLeave = React.useCallback(() => {
        if (session.state.hasUnsavedChanges) {
            setConfirmLeaveOpen(true)
            return
        }
        navigateAway()
    }, [session.state.hasUnsavedChanges, navigateAway])

    const handleConfirmLeave = React.useCallback(() => {
        setConfirmLeaveOpen(false)
        navigateAway()
    }, [navigateAway])

    const handleRequestSave = React.useCallback(() => {
        clearSaveError()
        setSaveOpen(true)
    }, [clearSaveError])

    const handleConfirmSave = React.useCallback(() => {
        void confirmSave(description, bump)
    }, [confirmSave, description, bump])

    if (!versions) {
        return <LoadingView/>
    }

    const overlay = (
        <>
            <EditorSaveModal
                isOpen={saveOpen}
                description={description}
                bump={bump}
                nextSemVer={session.state.nextSemVer}
                baseVersionLabel={session.state.baseVersionLabel}
                pendingOperationsCount={session.state.activeBranchCount}
                isSaving={session.isSaving}
                errorMessage={session.saveError}
                onDescriptionChange={setDescription}
                onBumpChange={setBump}
                onConfirmSave={handleConfirmSave}
                onCancel={() => setSaveOpen(false)}
            />
            <ConfirmDialog
                open={confirmLeaveOpen}
                onClose={() => setConfirmLeaveOpen(false)}
                onConfirm={handleConfirmLeave}
                tone='danger'
                title='Leave without saving?'
                message='You have unsaved choices. Go back without saving?'
                confirmLabel='Leave anyway'
                cancelLabel='Stay'
            />
        </>
    )

    return (
        <ProductVersionMergeContent
            productId={productId}
            versions={versions}
            isCompact={isCompact}
            selection={urlSelection}
            session={session.state}
            actions={session.actions}
            initialShowAllSteps={initialShowAllSteps}
            referenceKey={session.referenceKey}
            onReferenceKeyChange={session.setReferenceKey}
            onReferenceNeededChange={session.setReferenceNeeded}
            resultModel={session.mergedModel}
            referenceModel={session.referenceModel}
            renderViewport={({ peek, displayMode, colorMode, visibilityTick }) => {
                const viewModel = peek === 'new'
                    ? session.mergedModel
                    : (session.referenceModel ?? session.mergedModel)
                if (!viewModel) {
                    return null
                }
                const isNewPeek = peek === 'new'
                return (
                    <ModelView3D
                        ref={viewRef}
                        model={viewModel}
                        compareDisplayMode={isNewPeek ? displayMode : 'normal'}
                        compareRoleMap={isNewPeek ? session.originRoleMap : NO_ROLES}
                        compareColorInNormal={isNewPeek && colorMode === 'origin'}
                        compareKeepChangedColors={isNewPeek && colorMode === 'real'}
                        update={modelLoadVersion}
                        gridRevision={sceneTick + (visibilityTick ?? 0)}
                        highlighted={isNewPeek ? session.highlightedPaths : EMPTY_PATHS}
                        selected={isNewPeek ? session.selectedPaths : EMPTY_PATHS}
                    />
                )
            }}
            targetPickerOpen={targetPickerOpen}
            onOpenTargetPicker={() => setTargetPickerOpen(true)}
            onCloseTargetPicker={() => setTargetPickerOpen(false)}
            onSelectTarget={(source, target) => {
                setTargetPickerOpen(false)
                void replace(`/products/${productId}/versions/${source.versionId}+${target.versionId}/merge`)
            }}
            onRequestSave={handleRequestSave}
            onResetCamera={() => viewRef.current?.resetCamera()}
            onLeave={handleLeave}
            overlay={overlay}
        />
    )
}
