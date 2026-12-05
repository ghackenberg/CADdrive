export class AttachmentUpdate {
    name: string
    type: string
}

export class AttachmentCreate extends AttachmentUpdate {

}

export class AttachmentRead extends AttachmentCreate {
    userId: string
    productId: string
    attachmentId: string

    created: number
    updated: number
    deleted: number
}