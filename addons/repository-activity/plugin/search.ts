import type { PluginContext, QueryResult, SafeConnection, SearchItem, SearchRequest, SearchResponse } from '../../../src/plugins/sdk'
import { isActivitySourceId, parseRepositoryActivity, repositorySourceKinds, type ActivitySourceId, type RepositoryActivity } from '../shared/activity'
import { favouriteKey, readPreferences } from './favourites'

type RepositoryConnection = SafeConnection & { sourceId: ActivitySourceId }
interface Snapshot { sourceId: string; revision: number; activity: RepositoryActivity; fetchedAt?: number }

/** The provider shares the existing broker cache; it never owns credentials or a second persistent index. */
export function createRepositorySearch(context: PluginContext) {
  const snapshots = new Map<string, Snapshot>()
  const selected = () => context.connections.list().filter((connection): connection is RepositoryConnection => isActivitySourceId(connection.sourceId))
  const current = (connection: RepositoryConnection) => selected().some(value => value.id === connection.id && value.sourceId === connection.sourceId && value.revision === connection.revision && value.status === 'connected')

  return async (request: SearchRequest): Promise<SearchResponse> => {
    const signal = AbortSignal.any([context.signal, request.signal])
    signal.throwIfAborted()
    const connections = selected()
    const errors: string[] = []
    for (const [id, snapshot] of snapshots) {
      if (!connections.some(connection => connection.id === id && connection.status === 'connected' && connection.sourceId === snapshot.sourceId && connection.revision === snapshot.revision)) snapshots.delete(id)
    }
    const rows = await Promise.all(connections.map(async connection => {
      if (connection.status !== 'connected') {
        errors.push(`${connection.name}: ${connection.status === 'disconnected' ? 'Reconnect in Customize to search these repositories.' : 'The repository data source is unavailable.'}`)
        return []
      }
      let snapshot = snapshots.get(connection.id)
      const accept = (result: QueryResult) => {
        if (signal.aborted || !current(connection)) return
        if (result.data === undefined) return
        const activity = parseRepositoryActivity(result.data)
        if (activity.kind !== repositorySourceKinds[connection.sourceId]) throw new Error('Unexpected repository source kind.')
        snapshot = { sourceId: connection.sourceId, revision: connection.revision, activity, fetchedAt: result.fetchedAt }
        snapshots.set(connection.id, snapshot)
      }
      try {
        const result = await context.query(connection.id, 'repository-activity', {}, {
          signal, refresh: request.refresh, seenAt: snapshot?.fetchedAt,
          onStale: result => {
            try { accept(result) } catch { /* Keep any earlier valid snapshot until the query completes. */ }
          },
        })
        signal.throwIfAborted()
        accept(result)
        if (result.error || result.status === 'error' || result.data === undefined) {
          errors.push(`${connection.name}: Repository data could not be refreshed.${snapshot ? ' Showing the last available repositories.' : ''}`)
        }
      } catch {
        signal.throwIfAborted()
        errors.push(`${connection.name}: Repository data could not be read.${snapshot ? ' Showing the last available repositories.' : ''}`)
      }
      if (!current(connection)) return []
      const repositories = new Map(snapshot?.activity.repositories.map(repository => [repository.id, repository]) ?? [])
      try {
        const preferences = readPreferences(context.storage.read({ version: 1, favourites: [] }))
        for (const favourite of preferences.favourites) {
          if (favourite.connectionId === connection.id && favourite.sourceId === connection.sourceId && favourite.connectionRevision === connection.revision && !repositories.has(favourite.repository.id)) repositories.set(favourite.repository.id, favourite.repository)
        }
      } catch {
        errors.push(`${connection.name}: Saved favourites could not be read. Their data has been retained.`)
      }
      return Array.from(repositories.values(), (repository): SearchItem => ({
        id: favouriteKey(connection.id, repository.id),
        title: repository.name.slice(0, 4096),
        description: `${repository.fullName} · ${connection.name}`.slice(0, 8192),
        keywords: [repository.fullName, connection.name, repositorySourceKinds[connection.sourceId], ...(repository.branch ? [repository.branch] : []), ...(repository.remoteUrl ? [repository.remoteUrl] : [])].map(value => value.slice(0, 4096)),
        ...(repository.remoteUrl ? { url: repository.remoteUrl } : {}),
      }))
    }))
    signal.throwIfAborted()
    return { items: rows.flat(), ...(errors.length ? { error: errors.join(' ').slice(0, 4000) } : {}) }
  }
}
