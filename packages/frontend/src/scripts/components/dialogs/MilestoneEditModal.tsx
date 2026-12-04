import * as React from 'react'
import { useHistory, useParams } from 'react-router'

import { MemberRead, MilestoneRead, ProductRead, UserRead } from 'productboard-common'

import { UserContext } from '../../contexts/User'
import { calculateActual } from '../../functions/burndown'
import { useMilestone, useProduct } from '../../hooks/entity'
import { useIssues, useMembers } from '../../hooks/list'
import { useIssuesComments } from '../../hooks/map'
import { useModalRoute } from '../../hooks/useModalRoute'
import { MilestoneForm, useMilestoneForm } from '../forms/MilestoneForm'
import { FormModalFooter, FormModalReadOnlyNotice } from '../modal/FormModalFooter'
import { Modal } from '../modal/Modal'
const LazyBurndownChartWidget = React.lazy(() =>
    import('../widgets/BurndownChart').then(module => ({ default: module.BurndownChartWidget }))
)

export interface MilestoneEditModalContentProps {
    open?: boolean
    portal?: boolean
    productId: string
    milestoneId: string
    milestone?: MilestoneRead
    product?: ProductRead
    members?: MemberRead[]
    contextUser?: UserRead | null
    isLoading?: boolean
    burndownPreview?: React.ReactNode
    renderBurndownPreview?: (start: number, end: number) => React.ReactNode
    onClose: () => void
    onSaved: (savedMilestone: MilestoneRead, isNew: boolean) => void
}

export const MilestoneEditModalContent: React.FC<MilestoneEditModalContentProps> = ({
    open = true,
    portal = true,
    productId,
    milestoneId,
    milestone,
    product,
    members,
    contextUser,
    isLoading = false,
    burndownPreview,
    renderBurndownPreview,
    onClose,
    onSaved
}) => {
    const labelInputRef = React.useRef<HTMLInputElement>(null)
    const form = useMilestoneForm({
        productId,
        milestoneId,
        milestone,
        members,
        contextUser,
        onSaved
    })

    const resolvedBurndown = burndownPreview ?? (
        !form.isNew && renderBurndownPreview
            ? renderBurndownPreview(form.start.getTime(), form.end.getTime())
            : undefined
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
            title={form.isNew ? 'New Milestone' : 'Edit Milestone'}
            subtitle={!form.isNew && milestone ? milestone.label : product?.name}
            closeLabel='Close milestone dialog'
            initialFocusRef={!isLoading && form.canSave ? labelInputRef : undefined}
            footer={
                <FormModalFooter
                    isLoading={isLoading}
                    canSave={form.canSave}
                    busy={form.isSaving}
                    canSubmit={!form.dateRangeError}
                    submitLabel={form.isNew ? 'Create Milestone' : 'Save'}
                    busyLabel={form.isNew ? 'Creating...' : 'Saving...'}
                    onClose={onClose}
                />
            }
        >
            {isLoading ? (
                <p className='app-modal-hint'>Loading milestone details...</p>
            ) : (
                <>
                    <FormModalReadOnlyNotice reason={!form.canSave ? form.saveDisabledReason : undefined}/>
                    <MilestoneForm
                        label={form.label}
                        onLabelChange={form.setLabel}
                        start={form.start}
                        onStartChange={form.setStart}
                        end={form.end}
                        onEndChange={form.setEnd}
                        canSave={form.canSave}
                        busy={form.isSaving}
                        dateRangeError={form.dateRangeError}
                        errorMessage={form.errorMessage}
                        labelInputRef={labelInputRef}
                        burndownPreview={resolvedBurndown}
                    />
                </>
            )}
        </Modal>
    )
}

export const MilestoneEditModal: React.FC = () => {
    const { productId, milestoneId } = useParams<{ productId: string; milestoneId: string }>()
    const history = useHistory()
    const { closeModal } = useModalRoute()
    const { contextUser } = React.useContext(UserContext)

    const isNew = milestoneId === 'new'
    const product = useProduct(productId)
    const members = useMembers(productId)
    const milestone = useMilestone(productId, milestoneId)
    const issues = useIssues(productId, isNew ? undefined : milestoneId)
    const comments = useIssuesComments(productId, isNew ? undefined : milestoneId)

    const isLoading = !product || !members || (!isNew && !milestone)
    const isDeleted = Boolean(product?.deleted || (!isNew && milestone?.deleted))

    React.useEffect(() => {
        if (isDeleted) {
            history.replace('/products')
        }
    }, [isDeleted, history])

    if (isDeleted) {
        return null
    }

    return (
        <MilestoneEditModalContent
            open={true}
            portal={true}
            productId={productId}
            milestoneId={milestoneId}
            milestone={milestone}
            product={product}
            members={members}
            contextUser={contextUser}
            isLoading={isLoading}
            renderBurndownPreview={!isNew && milestone && issues && comments ? (start, end) => (
                <React.Suspense fallback={<p className='app-modal-hint'>Loading burndown chart...</p>}>
                    <LazyBurndownChartWidget
                        start={start}
                        end={end}
                        total={issues.length}
                        actual={calculateActual(start, end, issues, comments)}
                    />
                </React.Suspense>
            ) : undefined}
            onClose={closeModal}
            onSaved={() => {
                closeModal()
            }}
        />
    )
}
