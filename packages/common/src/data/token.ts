// Create token

export class TokenCreateRequest {
    email: string
}
export class TokenCreateResponse {
    tokenId: string
}

// Activate token

export class TokenActivateRequest {
    code: string
}
export class TokenActivateResponse {
    jwt: string
}

// Refresh token

export class TokenRefreshResponse {
    jwt: string
}