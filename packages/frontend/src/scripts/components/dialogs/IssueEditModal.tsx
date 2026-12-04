import * as React from 'react'
import { useHistory, useLocation, useParams } from 'react-router'

import { IssueRead, MemberRead, MilestoneRead, ProductRead, UserRead } from 'productboard-common'

import { UserContext } from '../../contexts/User'
import { useIssue, useProduct } from '../../hooks/entity'
import { useMembers, useMilestones } from '../../hooks/list'
import { useModalRoute } from '../../hooks/useModalRoute'
import { IssueForm, useIssueForm } from '../forms/IssueForm'
import { SaveIcon } from '../icons/EditorIcons'
import { Modal } from '../modal/Modal'

export interface IssueEditModalContentProps {
    open?: boolean
    portal?: boolean
    productId: string
    issueId: string
    presetMilestoneId?: string
    lockMilestone?: boolean
    issue?: IssueRead
    product?: ProductRead
    members?: MemberRead[]
    milestones?: MilestoneRead[]
    contextUser?: UserRead | null
    isLoading?: boolean
    onClose: () => void
    onSaved: (savedIssue: IssueRead, isNew: boolean) => void
    renderMemberAvatar?: (userId: string) => React.ReactNode
    renderMemberName?: (userId: string) => React.ReactNode
}

export const IssueEditModalContent: React.FC<IssueEditModalContentProps> = ({
    open = true,
    portal = true,
    productId,
    issueId,
    presetMilestoneId,
    lockMilestone = false,
    issue,
    product,
    members,
    milestones,
    contextUser,
    isLoading = false,
    onClose,
    onSaved,
    renderMemberAvatar,
    renderMemberName
}) => {
    const labelInputRef = React.useRef<HTMLInputElement>(null)
    const form = useIssueForm({
        productId,
        issueId,
        presetMilestoneId,
        lockMilestone,
        issue,
        members,
        contextUser,
        onSaved
    })

    const subtitle = !form.isNew && issue
        ? (product?.name ? `#${issue.number} · ${product.name}` : `#${issue.number}`)
        : product?.name

    const footerContent = (!isLoading && form.canSave) ? (
        <>
            <button
                type='button'
                className='button stroke gray editor-icon-btn'
                disabled={form.isSaving}
                onClick={onClose}
            >
                <span>Cancel</span>
            </button>
            <button type='submit' className='button fill green editor-icon-btn' disabled={form.isSaving}>
                <SaveIcon/>
                <span>
                    {form.isNew
                        ? (form.isSaving ? 'Creating...' : 'Create Issue')
                        : (form.isSaving ? 'Saving...' : 'Save')}
                </span>
            </button>
        </>
    ) : (
        <button type='button' className='button stroke gray editor-icon-btn' disabled={form.isSaving} onClick={onClose}>
            <span>Close</span>
        </button>
    )

    return (
        <Modal
            open={open}
            onClose={onClose}
            as='form'
            onSubmit={form.handleSubmit}
            variant='dialog'
            size='md'
            busy={form.isSaving}
            portal={portal}
            title={form.isNew ? 'New Issue' : 'Edit Issue'}
            subtitle={subtitle}
            closeLabel='Close issue dialog'
            initialFocusRef={!isLoading && form.canSave ? labelInputRef : undefined}
            footer={footerContent}
        >
            {isLoading ? (
                <p className='app-modal-hint'>Loading issue details...</p>
            ) : (
                <>
                    {!form.canSave && form.saveDisabledReason && (
                        <p className='app-modal-hint'>
                            Read-only ({form.saveDisabledReason}).
                        </p>
                    )}
                    <IssueForm
                        productId={productId}
                        issueId={issueId}
                        issue={issue}
                        product={product}
                        members={members}
                        milestones={milestones}
                        label={form.label}
                        onLabelChange={form.setLabel}
                        milestoneId={form.milestoneId}
                        onMilestoneChange={form.setMilestoneId}
                        lockMilestone={lockMilestone}
                        assignedUserIds={form.assignedUserIds}
                        onToggleAssignee={form.toggleAssignee}
                        canSave={form.canSave}
                        busy={form.isSaving}
                        errorMessage={form.errorMessage}
                        labelInputRef={labelInputRef}
                        renderMemberAvatar={renderMemberAvatar}
                        renderMemberName={renderMemberName}
                    />
                </>
            )}
        </Modal>
    )
}

export const IssueEditModal: React.FC = () => {
    const { productId, milestoneId, issueId } = useParams<{
        productId: string
        milestoneId?: string
        issueId: string
    }>()
    const { search } = useLocation()
    const history = useHistory()
    const { closeModal } = useModalRoute()
    const { contextUser } = React.useContext(UserContext)

    const queryMilestone = new URLSearchParams(search).get('milestone') || undefined
    const presetMilestoneId = milestoneId || queryMilestone
    const lockMilestone = Boolean(milestoneId)

    const product = useProduct(productId)
    const members = useMembers(productId)
    const milestones = useMilestones(productId)
    const issue = useIssue(productId, issueId)

    const isNew = issueId === 'new'
    const isLoading = !product || !members || (!isNew && !issue)
    const isDeleted = Boolean(product?.deleted || (!isNew && issue?.deleted))

    React.useEffect(() => {
        if (isDeleted) {
            history.replace('/products')
        }
    }, [isDeleted, history])

    if (isDeleted) {
        return null
    }

    return (
        <IssueEditModalContent
            open={true}
            portal={true}
            productId={productId}
            issueId={issueId}
            presetMilestoneId={presetMilestoneId}
            lockMilestone={lockMilestone}
            issue={issue}
            product={product}
            members={members}
            milestones={milestones}
            contextUser={contextUser}
            isLoading={isLoading}
            onClose={closeModal}
            onSaved={() => {
                closeModal()
            }}
        />
    )
}