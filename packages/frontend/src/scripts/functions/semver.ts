import { VersionRead } from 'productboard-common'

export type SemVerBump = 'major' | 'minor' | 'patch'

export interface SemVer {
    major: number
    minor: number
    patch: number
}

export function computeNextSemVer(
    versions: VersionRead[] | undefined,
    baseVersion: VersionRead | null | undefined,
    bump: SemVerBump
): SemVer {
    const safeVersions = versions || []
    const relative = baseVersion || (safeVersions.length > 0 ? safeVersions[safeVersions.length - 1] : null)

    if (!relative && safeVersions.length === 0) {
        if (bump === 'major') {
            return { major: 1, minor: 0, patch: 0 }
        }
        if (bump === 'minor') {
            return { major: 0, minor: 1, patch: 0 }
        }
        return { major: 0, minor: 0, patch: 1 }
    }

    if (bump === 'major') {
        let major = relative ? relative.major + 1 : 1
        while (safeVersions.some(version => version.major === major)) {
            major++
        }
        return { major, minor: 0, patch: 0 }
    }

    if (bump === 'minor') {
        const major = relative ? relative.major : 0
        let minor = relative ? relative.minor + 1 : 1
        while (safeVersions.some(version => version.major === major && version.minor === minor)) {
            minor++
        }
        return { major, minor, patch: 0 }
    }

    const major = relative ? relative.major : 0
    const minor = relative ? relative.minor : 0
    let patch = relative ? relative.patch + 1 : 1
    while (safeVersions.some(version => version.major === major && version.minor === minor && version.patch === patch)) {
        patch++
    }
    return { major, minor, patch }
}

export function formatSemVer(semver: SemVer): string {
    return `${semver.major}.${semver.minor}.${semver.patch}`
}
