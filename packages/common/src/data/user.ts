export class UserUpdate {
    consent: boolean
    name: string
    emailNotification: boolean
}

export class UserCreate extends UserUpdate {

}

export class UserRead extends UserCreate {
    userId: string
    pictureId: string
    
    created: number
    updated: number
    deleted: number

    email: string
    admin?: boolean
}