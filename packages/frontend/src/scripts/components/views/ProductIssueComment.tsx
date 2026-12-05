import * as React from 'react'
import { useCallback, useContext, useMemo, useRef, useState } from 'react'
import { Redirect, useParams } from 'react-router'

import type { Group, Object3D } from 'three'

import { CommentRead, VersionRead } from 'productboard-common'

import { LoadingView } from './Loading'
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
import { computePath } from '../../functions/path'
import { formatModelGraphNodeName } from '../../functions/plainLabels'
import { formatDateHourMinute } from '../../functions/time'
import { useIssue, useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useComments, useMembers, useVersions } from '../../hooks/list'
import { useModalRoute } from '../../hooks/useModalRoute'
import { EditIcon, IssueIcon } from '../icons/EditorIcons'
import { LegalFooter } from '../snippets/LegalFooter'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { Toolbar, ToolbarButton, ToolbarDropdownItem } from '../toolbar/Toolbar'
import { MilestoneName } from '../values/MilestoneName'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { IssueThreadWorkspace, IssueThreadWorkspaceHandle } from '../widgets/IssueThreadWorkspace'
import { ProductView3D } from '../widgets/ProductView3D'

import LeftIcon from '/src/images/comment.png'
import RightIcon from '/src/images/part.png'

export const ProductIssueCommentView = () => {
    const { push } = useAsyncHistory()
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
    const workspaceRef = useRef<IssueThreadWorkspaceHandle>(null)

    const [selected, setSelected] = useState<Part[]>([])
    const [marked, setMarked] = useState<Part[]>([])
    const [availableParts, setAvailableParts] = useState<ModelPartOption[]>([])
    const [loadedVersion, setLoadedVersion] = useState<VersionRead | undefined>(undefined)
    const [partReferenceDragMode, setPartReferenceDragMode] = useState(false)
    const [contextComment, setContextComment] = useState<CommentRead>()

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
        setAvailableParts(collectModelPartOptions(models.model, formatModelGraphNodeName))
        if (models.version) {
            setLoadedVersion(models.version)
        }
    }, [])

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
        workspaceRef.current?.handleObject3DClick(version, object)
    }, [])

    const items: ProductFooterItem[] = [
        { text: 'Thread view', image: LeftIcon, hash: '' },
        { text: 'Model view', image: RightIcon, hash: '#model' }
    ]

    const stageContextActions: ToolbarDropdownItem[] = [
        contextUser ? (
            canEdit ? {
                key: 'edit-issue',
                label: 'Edit issue',
                icon: <EditIcon size={16}/>,
                onSelect: () => openModal(`/products/${productId}/issues/${issueId}/settings`)
            } : {
                key: 'edit-issue',
                label: 'Edit issue (requires role)',
                icon: <EditIcon size={16}/>,
                disabled: true,
                title: 'Requires project member role'
            }
        ) : {
            key: 'edit-issue',
            label: 'Edit issue (requires login)',
            icon: <EditIcon size={16}/>,
            to: '/auth/email'
        },
        backMilestoneScope ? {
            key: 'all-issues',
            label: 'Milestone issues',
            icon: <IssueIcon size={16}/>,
            to: `/products/${productId}/issues?scope=${encodeURIComponent(backMilestoneScope)}`
        } : {
            key: 'all-issues',
            label: 'All issues',
            icon: <IssueIcon size={16}/>,
            to: `/products/${productId}/issues`
        }
    ]

    return (
        ((issueId == 'new' || issue) && product) ? (
            (issue && issue.deleted) ? (
                <Redirect to='/' />
            ) : (
                <CommentContext.Provider value={{ contextComment, setContextComment }}>
                    <main className={`view product-issue-comment sidebar ${!hash ? 'hidden' : 'visible'}`}>
                        <div>
                            <Toolbar label='Issue toolbar'>
                                {contextUser ? (
                                    canEdit ? (
                                        <ToolbarButton
                                            variant='subtle'
                                            icon={<EditIcon size={16}/>}
                                            to={modalLink(`/products/${productId}/issues/${issueId}/settings`)}
                                            label={<><strong>Edit</strong> issue</>}
                                        />
                                    ) : (
                                        <ToolbarButton
                                            variant='subtle'
                                            icon={<EditIcon size={16}/>}
                                            disabled={true}
                                            title='Requires project member role'
                                            label={<><strong>Edit</strong> issue</>}
                                        >
                                            <span className='badge'>requires role</span>
                                        </ToolbarButton>
                                    )
                                ) : (
                                    <ToolbarButton
                                        variant='subtle'
                                        icon={<EditIcon size={16}/>}
                                        to='/auth/email'
                                        title='Sign in to edit this issue'
                                        label={<><strong>Edit</strong> issue</>}
                                    >
                                        <span className='badge'>requires login</span>
                                    </ToolbarButton>
                                )}
                            </Toolbar>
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
                                    availableParts={availableParts}
                                    partReferenceDragMode={partReferenceDragMode}
                                    onTogglePartReferenceDragMode={canEdit ? handleTogglePartReferenceDragMode : undefined}
                                    onOverPart={overPart}
                                    onOutPart={outPart}
                                    onClickPart={clickPart}
                                    onHoverPartOption={handleHoverPartOption}
                                    onMarkedPartsChange={setMarked}
                                />
                            </div>
                            <LegalFooter/>
                        </div>
                        <div ref={sidebarRef}>
                            <ProductView3D
                                productId={productId}
                                mouse={true}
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
                </CommentContext.Provider>
            )
        ) : (
            <LoadingView/>
        )
    )
}
