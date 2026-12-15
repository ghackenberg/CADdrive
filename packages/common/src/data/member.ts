export type MemberRole = 'manager' | 'engineer' | 'customer'

export class MemberUpdate {
    role: MemberRole
}

export class MemberCreate extends MemberUpdate {
    userId: string
}

export class MemberRead extends MemberCreate {
    productId: string
    memberId: string
    invitedByUserId?: string | null
    
    created: number
    updated: number
    deleted: number
}