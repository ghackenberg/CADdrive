import * as React from 'react'

import { IssueClient } from 'productboard-client'
import { IssueRead, MemberRead, MilestoneRead, UserRead } from 'productboard-common'

import { ConflictIcon } from '../icons/EditorIcons'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'

export interface UseIssueFormOptions {
    productId: string
    issueId: string
    presetMilestoneId?: string
    lockMilestone?: boolean
    issue?: IssueRead
    members?: MemberRead[]
    contextUser?: UserRead | null
    onSaved: (savedIssue: IssueRead, isNew: boolean) => void
}

export function useIssueForm({
    productId,
    issueId,
    presetMilestoneId,
    lockMilestone = false,
    issue,
    members,
    contextUser,
    onSaved
}: UseIssueFormOptions) {
    const isNew = issueId === 'new'
    const [label, setLabel] = React.useState(issue?.label || '')
    const [milestoneId, setMilestoneId] = React.useState(presetMilestoneId || issue?.milestoneId || '')
    const [assignedUserIds, setAssignedUserIds] = React.useState<string[]>(issue?.assignedUserIds || [])
    const [isSaving, setIsSaving] = React.useState(false)
    const [errorMessage, setErrorMessage] = React.useState<string>()

    React.useEffect(() => {
        if (issue) {
            setLabel(issue.label || '')
            setMilestoneId(lockMilestone && presetMilestoneId ? presetMilestoneId : (issue.milestoneId || ''))
            setAssignedUserIds(issue.assignedUserIds || [])
        } else if (isNew) {
            setLabel('')
            setMilestoneId(presetMilestoneId || '')
            setAssignedUserIds([])
        }
        setErrorMessage(undefined)
    }, [issue, isNew, presetMilestoneId, lockMilestone])

    const isProductMember = Boolean(
        contextUser && members && members.some(member => member.userId === contextUser.userId)
    )
    const canSave = Boolean(contextUser && (contextUser.admin || isProductMember))
    const saveDisabledReason = !contextUser
        ? 'requires login'
        : (!canSave ? 'requires role' : undefined)

    const toggleAssignee = React.useCallback((userId: string) => {
        setAssignedUserIds(prev => (
            prev.includes(userId)
                ? prev.filter(id => id !== userId)
                : [...prev, userId]
        ))
    }, [])

    const handleSubmit = React.useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!canSave || isSaving) {
            return
        }
        const trimmedLabel = label.trim()
        if (!trimmedLabel) {
            setErrorMessage('Please enter an issue title.')
            return
        }
        setIsSaving(true)
        setErrorMessage(undefined)
        try {
            const resolvedMilestone = (lockMilestone && presetMilestoneId)
                ? presetMilestoneId
                : (milestoneId || null)
            if (isNew) {
                const created = await IssueClient.addIssue(productId, {
                    label: trimmedLabel,
                    assignedUserIds,
                    milestoneId: resolvedMilestone
                })
                onSaved(created, true)
            } else {
                const updated = await IssueClient.updateIssue(productId, issueId, {
                    label: trimmedLabel,
                    assignedUserIds,
                    milestoneId: resolvedMilestone
                })
                onSaved(updated, false)
            }
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not save issue.')
            setIsSaving(false)
        }
    }, [canSave, isSaving, label, lockMilestone, presetMilestoneId, milestoneId, isNew, productId, issueId, assignedUserIds, onSaved])

    return {
        isNew,
        label,
        setLabel,
        milestoneId,
        setMilestoneId,
        assignedUserIds,
        toggleAssignee,
        isSaving,
        errorMessage,
        canSave,
        saveDisabledReason,
        handleSubmit
    }
}

export interface IssueFormProps {
    productId: string
    issueId: string
    issue?: IssueRead
    members?: MemberRead[]
    milestones?: MilestoneRead[]
    label: string
    onLabelChange: (value: string) => void
    milestoneId: string
    onMilestoneChange: (value: string) => void
    lockMilestone?: boolean
    assignedUserIds: string[]
    onToggleAssignee: (userId: string) => void
    canSave: boolean
    busy?: boolean
    errorMessage?: string
    labelInputRef?: React.RefObject<HTMLInputElement>
    renderMemberAvatar?: (userId: string) => React.ReactNode
    renderMemberName?: (userId: string) => React.ReactNode
}

export const IssueForm: React.FC<IssueFormProps> = ({
    productId,
    issueId,
    issue,
    members,
    milestones,
    label,
    onLabelChange,
    milestoneId,
    onMilestoneChange,
    lockMilestone = false,
    assignedUserIds,
    onToggleAssignee,
    canSave,
    busy = false,
    errorMessage,
    labelInputRef,
    renderMemberAvatar,
    renderMemberName
}) => {
    const disabled = !canSave || busy

    return (
        <div className='app-modal-fields'>
            {issue && issueId !== 'new' && (
                <div className='app-modal-meta'>
                    <span>Issue #{issue.number}</span>
                    <span className={`app-modal-pill app-modal-pill--${issue.state === 'open' ? 'open' : 'closed'}`}>
                        {issue.state}
                    </span>
                </div>
            )}

            <div className='app-modal-field'>
                <label htmlFor='modal-issue-label'>Title</label>
                <input
                    id='modal-issue-label'
                    ref={labelInputRef}
                    type='text'
                    className='app-modal-input'
                    placeholder='Describe the issue...'
                    required={true}
                    disabled={disabled}
                    value={label}
                    onChange={event => onLabelChange(event.currentTarget.value)}
                />
            </div>

            <div className='app-modal-field'>
                <label htmlFor='modal-issue-milestone'>Milestone</label>
                <select
                    id='modal-issue-milestone'
                    className='app-modal-select'
                    value={milestoneId}
                    disabled={disabled || lockMilestone}
                    onChange={event => onMilestoneChange(event.currentTarget.value)}
                >
                    <option value=''>None</option>
                    {milestones?.map(milestone => (
                        <option key={milestone.milestoneId} value={milestone.milestoneId}>
                            {milestone.label}
                        </option>
                    ))}
                </select>
            </div>

            <div className='app-modal-field'>
                <span className='app-modal-label'>Assignees</span>
                {members && members.length > 0 ? (
                    <div className='app-modal-assignee-list'>
                        {members.map(member => {
                            const checked = assignedUserIds.includes(member.userId)
                            return (
                                <label key={member.memberId} className='app-modal-checkbox-row'>
                                    <input
                                        type='checkbox'
                                        checked={checked}
                                        disabled={disabled}
                                        onChange={() => onToggleAssignee(member.userId)}
                                    />
                                    {renderMemberAvatar
                                        ? renderMemberAvatar(member.userId)
                                        : <ProductUserPicture userId={member.userId} productId={productId} class='icon small round'/>}
                                    <span>
                                        {renderMemberName
                                            ? renderMemberName(member.userId)
                                            : <ProductUserName userId={member.userId} productId={productId}/>}
                                    </span>
                                </label>
                            )
                        })}
                    </div>
                ) : (
                    <p className='app-modal-hint'>No product members available.</p>
                )}
            </div>

            {errorMessage && (
                <div className='app-modal-error' role='alert'>
                    <ConflictIcon/>
                    <span>{errorMessage}</span>
                </div>
            )}
        </div>
    )
}
