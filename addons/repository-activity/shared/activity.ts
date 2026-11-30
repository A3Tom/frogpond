/** Plain-JSON contract shared by the separately compiled sources and repository view. */
export type ActivityKind = 'github' | 'local' | 'azure'

export const repositorySourceKinds = {
  'local.repositories': 'local',
  'github.repositories': 'github',
  'azure.devops': 'azure',
} as const
export type ActivitySourceId = keyof typeof repositorySourceKinds

export function isActivitySourceId(value: unknown): value is ActivitySourceId {
  return typeof value === 'string' && Object.hasOwn(repositorySourceKinds, value)
}

export type ActivityRepository = {
  id: string
  name: string
  fullName: string
  remoteUrl: string | null
  localPath: string | null
  lastActivityAt: string | null
  lastCommitAt: string | null
  branch: string | null
  dirty: boolean | null
}

export type RepositoryActivity = {
  version: 1
  kind: ActivityKind
  repositories: ActivityRepository[]
  scannedAt: string
  notices: string[]
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function safeRemoteUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096) return null
  try {
    const url = new URL(value)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null
    // Query strings and fragments can carry credentials and are unnecessary for repository links.
    if (url.search || url.hash) return null
    return url.href
  } catch { return null }
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value))
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isRepository(value: unknown): value is ActivityRepository {
  if (!isRecord(value)) return false
  return typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.name === 'string' && value.name.length > 0 &&
    typeof value.fullName === 'string' && value.fullName.length > 0 &&
    (value.remoteUrl === null || safeRemoteUrl(value.remoteUrl) !== null) &&
    isNullableString(value.localPath) && isNullableString(value.branch) &&
    (value.lastActivityAt === null || isDate(value.lastActivityAt)) &&
    (value.lastCommitAt === null || isDate(value.lastCommitAt)) &&
    (value.dirty === null || typeof value.dirty === 'boolean')
}

export function isRepositoryActivity(value: unknown): value is RepositoryActivity {
  if (!isRecord(value) || value.version !== 1 || value.kind !== 'github' && value.kind !== 'local' && value.kind !== 'azure') return false
  if (!isDate(value.scannedAt) || !Array.isArray(value.notices) || !value.notices.every(item => typeof item === 'string')) return false
  if (!Array.isArray(value.repositories) || !value.repositories.every(isRepository)) return false
  const ids = value.repositories.map(repository => repository.id)
  return new Set(ids).size === ids.length
}

export function parseRepositoryActivity(value: unknown): RepositoryActivity {
  if (!isRepositoryActivity(value)) throw new Error('The repository connection returned an unsupported response. Refresh or update its package.')
  return value
}

export function validateActivityQuery(capability: string, params: unknown): void {
  if (capability !== 'repository-activity') throw new Error('This connection does not support that query.')
  if (!isRecord(params) || Object.keys(params).length !== 0) throw new Error('Repository activity queries take an empty parameter object.')
}
