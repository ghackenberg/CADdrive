export class MilestoneUpdate {
    label: string
    
    start: number
    end: number
}

export class MilestoneCreate extends MilestoneUpdate {
}

export class MilestoneRead extends MilestoneCreate {
    userId: string
    productId: string
    milestoneId: string

    created: number
    updated: number
    deleted: number

    // Computed properties

    openIssueCount?: number
    closedIssueCount?: number
}