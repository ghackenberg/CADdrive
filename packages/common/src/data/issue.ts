export class IssueUpdate {
    label: string
    assignedUserIds: string[]
    milestoneId: string
}

export class IssueCreate extends IssueUpdate {
}

export class IssueRead extends IssueCreate {
    userId: string
    productId: string
    issueId: string

    created: number
    updated: number
    deleted: number

    number: number
    state: 'open' | 'closed'

    // Computed properties

    commentCount?: number
    attachmentCount?: number
    partCount?: number
}