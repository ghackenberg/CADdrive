import * as React from 'react'

import { IssueRead } from 'productboard-common'

import { CheckIcon, DeleteIcon, EditIcon, IssueIcon, RotateIcon } from '../icons/EditorIcons'
import { Toolbar, ToolbarButton, ToolbarDropdownItem, ToolbarRouteTarget, ToolbarSpacer } from '../toolbar/Toolbar'

export interface IssueDetailToolbarProps {
    issue?: IssueRead
    hasUser: boolean
    canEdit: boolean
    editTo: ToolbarRouteTarget
    authTo?: ToolbarRouteTarget
    busy?: boolean
    onRequestToggle?: (action: 'close' | 'reopen') => void
    onRequestDelete?: () => void
}

export const IssueDetailToolbar: React.FC<IssueDetailToolbarProps> = ({
    issue,
    hasUser,
    canEdit,
    editTo,
    authTo = '/auth/email',
    busy = false,
    onRequestToggle,
    onRequestDelete
}) => {
    const isOpen = issue?.state === 'open'
    const nextToggleAction: 'close' | 'reopen' = isOpen ? 'close' : 'reopen'

    return (
        <Toolbar label='Issue toolbar'>
            {hasUser ? (
                canEdit ? (
                    issue ? (
                        <>
                            <ToolbarButton
                                variant='subtle'
                                icon={isOpen ? <CheckIcon size={16}/> : <RotateIcon size={16}/>}
                                label={isOpen ? <><strong>Close</strong> issue</> : <><strong>Re-open</strong> issue</>}
                                title={isOpen ? 'Close issue' : 'Re-open issue'}
                                ariaLabel={isOpen ? `Close issue #${issue.number}` : `Re-open issue #${issue.number}`}
                                disabled={busy}
                                onClick={() => onRequestToggle?.(nextToggleAction)}
                            />
                            <ToolbarButton
                                variant='subtle'
                                icon={<EditIcon size={16}/>}
                                to={editTo}
                                title='Edit issue'
                                ariaLabel={`Edit issue #${issue.number}`}
                                label={<><strong>Edit</strong> issue</>}
                            />
                            <ToolbarSpacer/>
                            <ToolbarButton
                                variant='danger'
                                icon={<DeleteIcon size={16}/>}
                                label={<><strong>Delete</strong> issue</>}
                                title='Delete issue'
                                ariaLabel={`Delete issue #${issue.number}`}
                                disabled={busy}
                                onClick={onRequestDelete}
                            />
                        </>
                    ) : (
                        <ToolbarButton
                            variant='subtle'
                            icon={<EditIcon size={16}/>}
                            to={editTo}
                            title='Edit issue'
                            label={<><strong>Edit</strong> issue</>}
                        />
                    )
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
                    to={authTo}
                    title='Sign in to edit this issue'
                    label={<><strong>Edit</strong> issue</>}
                >
                    <span className='badge'>requires login</span>
                </ToolbarButton>
            )}
        </Toolbar>
    )
}

export interface BuildIssueStageContextActionsOptions {
    productId: string
    issue?: IssueRead
    hasUser: boolean
    canEdit: boolean
    busy?: boolean
    backMilestoneScope?: string
    authTo?: ToolbarRouteTarget
    onEditIssue: () => void
    onRequestToggle?: (action: 'close' | 'reopen') => void
    onRequestDelete?: () => void
}

export function buildIssueStageContextActions({
    productId,
    issue,
    hasUser,
    canEdit,
    busy = false,
    backMilestoneScope,
    authTo = '/auth/email',
    onEditIssue,
    onRequestToggle,
    onRequestDelete
}: BuildIssueStageContextActionsOptions): ToolbarDropdownItem[] {
    const issueActions: ToolbarDropdownItem[] = hasUser ? (
        canEdit ? (
            issue ? [
                {
                    key: 'toggle-issue',
                    label: issue.state === 'open' ? 'Close issue' : 'Re-open issue',
                    icon: issue.state === 'open' ? <CheckIcon size={16}/> : <RotateIcon size={16}/>,
                    disabled: busy,
                    onSelect: () => onRequestToggle?.(issue.state === 'open' ? 'close' : 'reopen')
                },
                {
                    key: 'edit-issue',
                    label: 'Edit issue',
                    icon: <EditIcon size={16}/>,
                    onSelect: onEditIssue
                },
                {
                    key: 'delete-issue',
                    label: 'Delete issue',
                    icon: <DeleteIcon size={16}/>,
                    tone: 'danger',
                    disabled: busy,
                    onSelect: onRequestDelete
                }
            ] : [
                {
                    key: 'edit-issue',
                    label: 'Edit issue',
                    icon: <EditIcon size={16}/>,
                    onSelect: onEditIssue
                }
            ]
        ) : [
            {
                key: 'edit-issue',
                label: 'Edit issue (requires role)',
                icon: <EditIcon size={16}/>,
                disabled: true,
                title: 'Requires project member role'
            }
        ]
    ) : [
        {
            key: 'edit-issue',
            label: 'Edit issue (requires login)',
            icon: <EditIcon size={16}/>,
            to: authTo
        }
    ]

    const listAction: ToolbarDropdownItem = backMilestoneScope ? {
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

    return [
        ...issueActions,
        { kind: 'separator', key: 'issue-actions-sep' },
        listAction
    ]
}
