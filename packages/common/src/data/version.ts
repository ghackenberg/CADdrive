export type ModelType = 'dae' | 'stl' | 'ply' | 'fbx' | 'glb' | 'ldr' | 'mpd' | 'ldraw-model' | 'FCStd' | 'stp' | 'step'

export type DeltaType = 'ldraw-delta' | null

export type ImageType = 'png' | null

export class VersionUpdate {
    baseVersionIds: string[]
    
    major: number
    minor: number
    patch: number
    
    description: string
}
export class VersionCreate extends VersionUpdate {
}

export class VersionRead extends VersionCreate {
    userId: string
    productId: string
    versionId: string

    created: number
    updated: number
    deleted: number
    
    modelType: ModelType
    deltaType: DeltaType
    imageType: ImageType
}
