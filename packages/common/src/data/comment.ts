export class CommentUpdate {
    text: string
}

export class CommentCreate extends CommentUpdate {
    action: 'none' | 'close' | 'reopen'
}

export class CommentRead extends CommentCreate {
    userId: string
    productId: string
    issueId: string
    commentId: string

    created: number
    updated: number
    deleted: number
}