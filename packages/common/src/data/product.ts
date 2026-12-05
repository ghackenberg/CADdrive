export class ProductUpdate {
    name: string
    description: string
    public: boolean
}

export class ProductCreate extends ProductUpdate {
}

export class ProductRead extends ProductCreate {
    userId: string
    productId: string

    created: number
    updated: number
    deleted: number

    // Computed properties

    versionCount?: number
    openIssueCount?: number
    closedIssueCount?: number
    openMilestoneCount?: number
    closedMilestoneCount?: number
    memberCount?: number
}