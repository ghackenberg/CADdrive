import * as React from 'react'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Redirect, useHistory, useParams } from 'react-router'

import type { Group, Object3D } from 'three'

import { CommentClient, IssueClient } from 'productboard-client'
import { CommentPreviewUpload, CommentRead, VersionRead } from 'productboard-common'
import { parseUvrSubmodelName } from 'productboard-ldraw'

import { LoadingView } from './Loading'
import { buildIssueStageContextActions, IssueDetailToolbar } from './ProductIssueCommentContent'
import { CommentContext } from '../../contexts/Comment'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import {
    ModelPartOption,
    Part,
    collectModelPartOptions,
    collectPartsFromMarkdown
} from '../../functions/commentContent'
import { groupCommentPartsForPreview } from '../../functions/commentPreviews'
import { computePath } from '../../functions/path'
import { formatModelGraphNodeName } from '../../functions/plainLabels'
import { renderHighlightedModelPreview } from '../../functions/render'
import { formatDateHourMinute } from '../../functions/time'
import { useIssue, useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useComments, useMembers, useVersions } from '../../hooks/list'
import { useModalRoute } from '../../hooks/useModalRoute'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { MilestoneName } from '../values/MilestoneName'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { IssueThreadWorkspace, IssueThreadWorkspaceHandle } from '../widgets/IssueThreadWorkspace'
import { ProductView3D } from '../widgets/ProductView3D'

import LeftIcon from '/src/images/comment.png'
import RightIcon from '/src/images/part.png'

export { buildIssueStageContextActions, IssueDetailToolbar } from './ProductIssueCommentContent'
export type { BuildIssueStageContextActionsOptions, IssueDetailToolbarProps } from './ProductIssueCommentContent'

export const ProductIssueCommentView = () => {
    const { push } = useAsyncHistory()
    const history = useHistory()
    const { contextUser } = useContext(UserContext)
    const { contextVersion, setContextVersion } = useContext(VersionContext)
    const { hash, search } = useDisplayLocation()
    const { modalLink, openModal } = useModalRoute()
    const { productId, milestoneId, issueId } = useParams<{ productId: string, milestoneId?: string, issueId: string }>()
    const queryScope = new URLSearchParams(search).get('scope') || undefined
    const backMilestoneScope = milestoneId || queryScope || undefined

    const product = useProduct(productId)
    const members = useMembers(productId)
    const versions = useVersions(productId)
    const issue = useIssue(productId, issueId)
    const comments = useComments(productId, issueId)

    const sidebarRef = useRef<HTMLDivElement>(null)
    const loadedModelRef = useRef<Group | null>(null)
    const workspaceRef = useRef<IssueThreadWorkspaceHandle>(null)
    const revealNonceRef = useRef(0)

    const [selected, setSelected] = useState<Part[]>([])
    const [marked, setMarked] = useState<Part[]>([])
    const [revealObjectRequest, setRevealObjectRequest] = useState<{ objectPath: string; versionId?: string; nonce: number } | null>(null)
    const [availableParts, setAvailableParts] = useState<ModelPartOption[]>([])
    const [loadedVersion, setLoadedVersion] = useState<VersionRead | undefined>(undefined)
    const [partReferenceDragMode, setPartReferenceDragMode] = useState(false)
    const [contextComment, setContextComment] = useState<CommentRead>()
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [deleteError, setDeleteError] = useState<string>()
    const [toggleAction, setToggleAction] = useState<'close' | 'reopen'>()
    const [toggling, setToggling] = useState(false)
    const [toggleError, setToggleError] = useState<string>()

    const mountedRef = useRef(true)
    useEffect(() => () => {
        mountedRef.current = false
    }, [])

    useEffect(() => {
        setDeleteConfirmOpen(false)
        setDeleting(false)
        setDeleteError(undefined)
        setToggleAction(undefined)
        setToggling(false)
        setToggleError(undefined)
        setRevealObjectRequest(null)
    }, [productId, issueId])

    const activeVersion = useMemo(() => {
        if (contextVersion) {
            return contextVersion
        }
        if (loadedVersion) {
            return loadedVersion
        }
        const sorted = (versions || [])
            .filter(v => !v.deleted)
            .sort((a, b) => a.major - b.major || a.minor - b.minor || a.patch - b.patch || a.created - b.created)
        return sorted[sorted.length - 1]
    }, [contextVersion, loadedVersion, versions])

    const highlighted = useMemo(() => {
        const list: Part[] = []
        for (const comment of comments || []) {
            list.push(...collectPartsFromMarkdown(comment.text))
        }
        return list
    }, [comments])

    const canEdit = Boolean(
        contextUser && members && (
            contextUser.admin || members.some(member => member.userId === contextUser.userId)
        )
    )

    const handleTogglePartReferenceDragMode = useCallback(() => {
        setPartReferenceDragMode(prev => !prev)
    }, [])

    const handleModelsLoaded = useCallback((models: { model?: Group, compareModel?: Group, version?: VersionRead }) => {
        loadedModelRef.current = models.model ?? null
        setAvailableParts(collectModelPartOptions(models.model, formatModelGraphNodeName))
        if (models.version) {
            setLoadedVersion(models.version)
        }
    }, [])

    const handleRenderCommentPreviews = useCallback(async (parts: Part[]): Promise<CommentPreviewUpload[]> => {
        const model = loadedModelRef.current
        const currentVersionId = loadedVersion?.versionId || activeVersion?.versionId
        if (!model || !currentVersionId) {
            return []
        }
        const groups = groupCommentPartsForPreview(parts, 4)
        const uploads: CommentPreviewUpload[] = []
        for (const group of groups) {
            if (group.versionId !== currentVersionId) {
                continue
            }
            const blob = await renderHighlightedModelPreview(model, group.objectPaths)
            if (blob) {
                uploads.push({
                    preview: {
                        previewId: group.previewId,
                        versionId: group.versionId,
                        ...(group.versionLabel ? { versionLabel: group.versionLabel } : {}),
                        ...(group.variantKey ? { variantKey: group.variantKey } : {}),
                        ...(group.variantLabel ? { variantLabel: group.variantLabel } : {}),
                        objectPaths: group.objectPaths
                    },
                    blob
                })
            }
        }
        return uploads
    }, [activeVersion?.versionId, loadedVersion?.versionId])

    const handleHoverPartOption = useCallback((option: ModelPartOption | null) => {
        if (!option || !activeVersion) {
            setSelected([])
            return
        }
        setSelected([{
            productId,
            versionId: activeVersion.versionId,
            objectPath: option.objectPath,
            objectName: option.displayName
        }])
    }, [activeVersion, productId])

    const overPart = useCallback((_event: React.MouseEvent<HTMLElement>, part: Part) => {
        setSelected([part])
    }, [])

    const outPart = useCallback(() => {
        setSelected([])
    }, [])

    const clickPart = useCallback(async (event: React.MouseEvent<HTMLAnchorElement>, part: Part) => {
        event.preventDefault()
        setSelected([part])
        const nonce = ++revealNonceRef.current
        setRevealObjectRequest({
            objectPath: part.objectPath,
            versionId: part.versionId,
            nonce
        })
        if ((!contextVersion || contextVersion.versionId !== part.versionId) && versions) {
            const target = versions.find(v => v.versionId === part.versionId)
            if (target) {
                setContextVersion(target)
            }
        }
        if (sidebarRef.current && window.getComputedStyle(sidebarRef.current).display === 'none') {
            await push('#model')
        }
    }, [contextVersion, push, setContextVersion, versions])

    const overObject3D = useCallback((version: VersionRead, object: Object3D) => {
        setSelected([{
            productId,
            versionId: version.versionId,
            objectName: formatModelGraphNodeName(object.name) || object.name || 'Part',
            objectPath: computePath(object)
        }])
    }, [productId])

    const outObject3D = useCallback(() => {
        setSelected([])
    }, [])

    const clickObject3D = useCallback((version: VersionRead, object: Object3D) => {
        if (object.userData?.['isSubmodel']) {
            const subName = String(object.userData['submodel'] || object.name || '')
            if (parseUvrSubmodelName(subName).tier === 'feature') {
                return
            }
        }
        workspaceRef.current?.handleObject3DClick(version, object)
    }, [])

    const items: ProductFooterItem[] = [
        { text: 'Thread view', image: LeftIcon, hash: '' },
        { text: 'Model view', image: RightIcon, hash: '#model' }
    ]

    const issuesListPath = `/products/${productId}/issues`
    const editIssueModalPath = `/products/${productId}/issues/${issueId}/settings`
    const issueBusy = deleting || toggling

    async function handleConfirmDelete() {
        if (!issue || deleting) {
            return
        }
        setDeleting(true)
        setDeleteError(undefined)
        try {
            await IssueClient.deleteIssue(productId, issue.issueId)
            if (mountedRef.current) {
                setDeleteConfirmOpen(false)
                setDeleting(false)
                history.replace(issuesListPath)
            }
        } catch (error) {
            if (mountedRef.current) {
                setDeleteError(error instanceof Error ? error.message : 'Failed to delete issue.')
                setDeleting(false)
            }
        }
    }

    async function handleConfirmToggle() {
        if (!issue || !toggleAction || toggling) {
            return
        }
        setToggling(true)
        setToggleError(undefined)
        try {
            await CommentClient.addComment(productId, issue.issueId, {
                action: toggleAction,
                text: ''
            })
            if (mountedRef.current) {
                setToggleAction(undefined)
            }
        } catch (error) {
            if (mountedRef.current) {
                setToggleError(error instanceof Error ? error.message : 'Failed to update issue status.')
            }
        } finally {
            if (mountedRef.current) {
                setToggling(false)
            }
        }
    }

    const stageContextActions = buildIssueStageContextActions({
        productId,
        issue,
        hasUser: Boolean(contextUser),
        canEdit,
        busy: issueBusy,
        backMilestoneScope,
        authTo: modalLink('/auth/email'),
        onEditIssue: () => openModal(editIssueModalPath),
        onRequestToggle: action => {
            setToggleError(undefined)
            setToggleAction(action)
        },
        onRequestDelete: () => {
            setDeleteError(undefined)
            setDeleteConfirmOpen(true)
        }
    })

    return (
        ((issueId == 'new' || issue) && product) ? (
            product.deleted ? (
                <Redirect to='/'/>
            ) : (issue && issue.deleted) ? (
                <Redirect to={issuesListPath}/>
            ) : (
                <CommentContext.Provider value={{ contextComment, setContextComment }}>
                    <main className={`view product-issue-comment sidebar ${!hash ? 'hidden' : 'visible'}`}>
                        <div>
                            <IssueDetailToolbar
                                issue={issue}
                                hasUser={Boolean(contextUser)}
                                canEdit={canEdit}
                                editTo={modalLink(editIssueModalPath)}
                                authTo={modalLink('/auth/email')}
                                busy={issueBusy}
                                onRequestToggle={action => {
                                    setToggleError(undefined)
                                    setToggleAction(action)
                                }}
                                onRequestDelete={() => {
                                    setDeleteError(undefined)
                                    setDeleteConfirmOpen(true)
                                }}
                            />
                            <div className='header'>
                                <h1>
                                    <span className='number'>{issue.number}</span> {issue.label}
                                </h1>
                                <p>
                                    <ProductUserPicture productId={productId} userId={issue.userId} class='icon small round'/>
                                    <span> </span>
                                    <ProductUserName productId={productId} userId={issue.userId}/>
                                    <span> created this issue on <span className='date'>{formatDateHourMinute(new Date(issue.created))}</span></span>
                                </p>
                                <p>
                                    <span className={`state badge ${issue.state == 'open' ? 'red' : 'green'}`}>
                                        {issue.state}
                                    </span>
                                    {issue.milestoneId ? (
                                        <MilestoneName productId={productId} milestoneId={issue.milestoneId} class='milestone badge'/>
                                    ) : (
                                        <span className='milestone badge stroke'>not scheduled</span>
                                    )}
                                    {issue.assignedUserIds && issue.assignedUserIds.length > 0 ? (
                                        <span className='assignees'>
                                            {issue.assignedUserIds.map(assignedUserId => (
                                                <ProductUserPicture key={assignedUserId} productId={productId} userId={assignedUserId} class='icon small round'/>
                                            ))}
                                        </span>
                                    ) : (
                                        <span className='assignees badge stroke'>not assigned</span>
                                    )}
                                </p>
                            </div>
                            <div className='main'>
                                <IssueThreadWorkspace
                                    ref={workspaceRef}
                                    productId={productId}
                                    issueId={issueId}
                                    issue={issue}
                                    comments={comments}
                                    members={members}
                                    activeVersionId={activeVersion?.versionId}
                                    activeVersionLabel={activeVersion ? `${activeVersion.major}.${activeVersion.minor}.${activeVersion.patch}` : undefined}
                                    authTo={modalLink('/auth/email')}
                                    availableParts={availableParts}
                                    partReferenceDragMode={partReferenceDragMode}
                                    onTogglePartReferenceDragMode={canEdit ? handleTogglePartReferenceDragMode : undefined}
                                    onOverPart={overPart}
                                    onOutPart={outPart}
                                    onClickPart={clickPart}
                                    onHoverPartOption={handleHoverPartOption}
                                    onMarkedPartsChange={setMarked}
                                    onRenderCommentPreviews={handleRenderCommentPreviews}
                                />
                            </div>
                        </div>
                        <div ref={sidebarRef}>
                            <ProductView3D
                                productId={productId}
                                mouse={true}
                                variantTreeSelection={true}
                                revealObjectRequest={revealObjectRequest}
                                contextActions={stageContextActions}
                                highlighted={highlighted}
                                selected={selected}
                                marked={marked}
                                enablePartDrag={canEdit}
                                partReferenceDragMode={partReferenceDragMode}
                                onTogglePartReferenceDragMode={canEdit ? handleTogglePartReferenceDragMode : undefined}
                                onPartReferenceDragStart={(version, object, point) => workspaceRef.current?.handlePartReferenceDragStart(version, object, point)}
                                onPartReferenceDragMove={(version, object, point) => workspaceRef.current?.handlePartReferenceDragMove(version, object, point)}
                                onPartReferenceDragEnd={(version, object, point, cancelled) => workspaceRef.current?.handlePartReferenceDragEnd(version, object, point, cancelled)}
                                onModelsLoaded={handleModelsLoaded}
                                over={overObject3D}
                                out={outObject3D}
                                click={clickObject3D}
                            />
                        </div>
                    </main>
                    <ProductFooter items={items}/>
                    <ConfirmDialog
                        open={deleteConfirmOpen}
                        onClose={() => {
                            if (!deleting) {
                                setDeleteConfirmOpen(false)
                                setDeleteError(undefined)
                            }
                        }}
                        onClearError={() => setDeleteError(undefined)}
                        onConfirm={handleConfirmDelete}
                        title='Delete issue?'
                        subtitle={issue ? `#${issue.number} · ${issue.label}` : undefined}
                        message='This issue and its comments will be deleted. This action cannot be undone.'
                        confirmLabel={deleting ? 'Deleting...' : 'Delete'}
                        tone='danger'
                        busy={deleting}
                        errorMessage={deleteError}
                    />
                    <ConfirmDialog
                        open={Boolean(toggleAction)}
                        onClose={() => {
                            if (!toggling) {
                                setToggleAction(undefined)
                                setToggleError(undefined)
                            }
                        }}
                        onClearError={() => setToggleError(undefined)}
                        onConfirm={handleConfirmToggle}
                        title={toggleAction === 'close' ? 'Close issue?' : 'Re-open issue?'}
                        subtitle={issue ? `#${issue.number} · ${issue.label}` : undefined}
                        message={toggleAction === 'close'
                            ? 'Close this issue without adding a comment?'
                            : 'Re-open this issue without adding a comment?'}
                        confirmLabel={toggling
                            ? 'Updating...'
                            : (toggleAction === 'close' ? 'Close issue' : 'Re-open issue')}
                        tone='primary'
                        busy={toggling}
                        errorMessage={toggleError}
                    />
                </CommentContext.Provider>
            )
        ) : (
            <LoadingView/>
        )
    )
}
