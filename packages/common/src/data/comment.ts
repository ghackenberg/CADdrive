export interface CommentPreviewRef {
    previewId: string
    versionId: string
    versionLabel?: string
    variantKey?: string
    variantLabel?: string
    objectPaths: string[]
    storagePath: string
}

export class CommentUpdate {
    text: string
    previews?: CommentPreviewRef[]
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