export interface SoleManagerBlockingProduct {
    productId: string
    name: string
}

export interface DeleteAccountResult {
    deleted: true
    deletedSoloProducts: number
    leftSharedProducts: number
}

export interface ActiveProductMember {
    memberId: string
    userId: string
    role: string
}

export interface AccountProductInfo {
    productId: string
    name: string
    activeMembers: ActiveProductMember[]
}

export interface AccountDeletionStore {
    getUserEmail(uid: string): Promise<string | null>
    findActiveProductsForMember(uid: string): Promise<AccountProductInfo[]>
    leaveSharedProduct(productId: string, uid: string, now: number): Promise<void>
    hardDeleteSoloProduct(productId: string): Promise<void>
    deleteUserStorage(uid: string): Promise<void>
    deleteOtpTokensByEmail(email: string): Promise<void>
    anonymizePublicUserAndDeleteUser(uid: string, now: number): Promise<void>
}

export interface AccountDeletionAuth {
    deleteUser(uid: string): Promise<void>
}

export interface ExecuteAccountDeletionDeps {
    uid: string
    store: AccountDeletionStore
    auth: AccountDeletionAuth
    now?: () => number
}

export class SoleManagerError extends Error {
    readonly blockingProducts: SoleManagerBlockingProduct[]

    constructor(blockingProducts: SoleManagerBlockingProduct[]) {
        super('Cannot delete account while you are the sole manager of shared products.')
        this.name = 'SoleManagerError'
        this.blockingProducts = blockingProducts
    }
}

function getAuthErrorCode(err: unknown): string {
    if (!err || typeof err !== 'object') {
        return ''
    }
    const record = err as Record<string, unknown>
    if (typeof record['code'] === 'string') {
        return record['code']
    }
    const errorInfo = record['errorInfo']
    if (errorInfo && typeof errorInfo === 'object') {
        const infoCode = (errorInfo as Record<string, unknown>)['code']
        if (typeof infoCode === 'string') {
            return infoCode
        }
    }
    return ''
}

export function classifyUserProducts(
    uid: string,
    products: AccountProductInfo[]
): {
    blockingProducts: SoleManagerBlockingProduct[]
    soloProductIds: string[]
    sharedProductIds: string[]
} {
    const blockingProducts: SoleManagerBlockingProduct[] = []
    const soloProductIds: string[] = []
    const sharedProductIds: string[] = []

    for (const product of products) {
        const otherMembers = product.activeMembers.filter(member => member.userId !== uid)
        if (otherMembers.length === 0) {
            soloProductIds.push(product.productId)
            continue
        }

        const uidIsManager = product.activeMembers.some(
            member => member.userId === uid && member.role === 'manager'
        )
        const otherHasManager = otherMembers.some(member => member.role === 'manager')
        if (uidIsManager && !otherHasManager) {
            blockingProducts.push({
                productId: product.productId,
                name: product.name
            })
        } else {
            sharedProductIds.push(product.productId)
        }
    }

    return {
        blockingProducts,
        soloProductIds,
        sharedProductIds
    }
}

export async function executeAccountDeletion({
    uid,
    store,
    auth,
    now = () => Date.now()
}: ExecuteAccountDeletionDeps): Promise<DeleteAccountResult> {
    const products = await store.findActiveProductsForMember(uid)
    const { blockingProducts, soloProductIds, sharedProductIds } = classifyUserProducts(uid, products)

    if (blockingProducts.length > 0) {
        throw new SoleManagerError(blockingProducts)
    }

    const timestamp = now()
    const email = await store.getUserEmail(uid)

    for (const productId of sharedProductIds) {
        await store.leaveSharedProduct(productId, uid, timestamp)
    }

    for (const productId of soloProductIds) {
        await store.hardDeleteSoloProduct(productId)
    }

    await store.deleteUserStorage(uid)

    if (email) {
        await store.deleteOtpTokensByEmail(email)
    }

    await store.anonymizePublicUserAndDeleteUser(uid, timestamp)

    try {
        await auth.deleteUser(uid)
    } catch (err) {
        if (getAuthErrorCode(err) !== 'auth/user-not-found') {
            throw err
        }
    }

    return {
        deleted: true,
        deletedSoloProducts: soloProductIds.length,
        leftSharedProducts: sharedProductIds.length
    }
}
