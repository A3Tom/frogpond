import { isRecord, isRepositoryActivity, type ActivityRepository } from '../shared/activity'

export type Favourite = {
  connectionId: string
  sourceId: 'local.repositories' | 'github.repositories'
  connectionRevision: number
  repository: ActivityRepository
}

export type RepositorySection = 'favourites' | 'recent'
export type RepositoryPreferences = {
  version: 1
  favourites: Favourite[]
  collapsed?: Record<RepositorySection, boolean>
}

export function favouriteKey(connectionId: string, repositoryId: string): string {
  return JSON.stringify([connectionId, repositoryId])
}

const unsupported = 'Your saved repository preferences use an unsupported format. Your data has been retained.'

/** Only consume known formats, and never retain mutable objects supplied by storage. */
export function readPreferences(value: unknown): RepositoryPreferences {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.favourites)) throw new Error(unsupported)
  let collapsed: RepositoryPreferences['collapsed']
  if (value.collapsed !== undefined) {
    if (!isRecord(value.collapsed)) throw new Error(unsupported)
    const { favourites, recent } = value.collapsed
    if (typeof favourites !== 'boolean' || typeof recent !== 'boolean') throw new Error(unsupported)
    collapsed = { favourites, recent }
  }
  const keys = new Set<string>()
  const favourites = value.favourites.map((item: unknown): Favourite => {
    if (!isRecord(item) || typeof item.connectionId !== 'string' || !item.connectionId ||
        item.sourceId !== 'local.repositories' && item.sourceId !== 'github.repositories' ||
        typeof item.connectionRevision !== 'number' || !Number.isSafeInteger(item.connectionRevision) || item.connectionRevision < 0) {
      throw new Error(unsupported)
    }
    // Reuse the source contract so persisted snapshots receive the same URL/date checks.
    const snapshot = {
      version: 1,
      kind: item.sourceId === 'local.repositories' ? 'local' : 'github',
      scannedAt: '2000-01-01T00:00:00Z',
      notices: [],
      repositories: [item.repository],
    }
    if (!isRepositoryActivity(snapshot)) throw new Error(unsupported)
    const repository = snapshot.repositories[0]!
    const key = favouriteKey(item.connectionId, repository.id)
    if (keys.has(key)) throw new Error(unsupported)
    keys.add(key)
    return {
      connectionId: item.connectionId,
      sourceId: item.sourceId,
      connectionRevision: item.connectionRevision,
      repository: {
        id: repository.id,
        name: repository.name,
        fullName: repository.fullName,
        remoteUrl: repository.remoteUrl,
        localPath: repository.localPath,
        lastActivityAt: repository.lastActivityAt,
        lastCommitAt: repository.lastCommitAt,
        branch: repository.branch,
        dirty: repository.dirty,
      },
    }
  })
  return {
    version: 1,
    favourites,
    ...(collapsed ? { collapsed } : {}),
  }
}

/** Move within the complete saved order so filtered-out favourites keep their order. */
export function moveFavourite(favourites: Favourite[], key: string, targetKey: string): Favourite[] {
  if (key === targetKey) return favourites
  const index = favourites.findIndex(item => favouriteKey(item.connectionId, item.repository.id) === key)
  const target = favourites.findIndex(item => favouriteKey(item.connectionId, item.repository.id) === targetKey)
  if (index < 0 || target < 0) return favourites
  const next = [...favourites]
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved!)
  return next
}
