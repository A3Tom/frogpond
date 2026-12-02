import type { PluginContext, QueryResult, SafeConnection, SearchItem, SearchRequest, SearchResponse } from '../../../src/plugins/sdk'
import { isActivitySourceId, parseRepositoryActivity, repositorySourceKinds, type ActivitySourceId, type RepositoryActivity } from '../shared/activity'
import { favouriteKey, readPreferences, type Favourite } from './favourites'

type RepositoryConnection = SafeConnection & { sourceId: ActivitySourceId }
interface Snapshot { sourceId: string; revision: number; activity: RepositoryActivity; fetchedAt?: number }
interface ConnectionResult { connection: RepositoryConnection; snapshot?: Snapshot; error?: string }

/** The provider shares the existing broker cache; it never owns credentials or a second persistent index. */
export function createRepositorySearch(context: PluginContext) {
  const snapshots = new Map<string, Snapshot>()
  const selected = () => context.connections.list().filter((connection): connection is RepositoryConnection => isActivitySourceId(connection.sourceId))
  const current = (connection: RepositoryConnection) => selected().some(value => value.id === connection.id && value.sourceId === connection.sourceId && value.revision === connection.revision && value.status === 'connected')

  return async (request: SearchRequest): Promise<SearchResponse> => {
    const signal = AbortSignal.any([context.signal, request.signal])
    signal.throwIfAborted()
    const connections = selected()
    for (const [id, snapshot] of snapshots) {
      if (!connections.some(connection => connection.id === id && connection.status === 'connected' && connection.sourceId === snapshot.sourceId && connection.revision === snapshot.revision)) snapshots.delete(id)
    }
    let favourites: Favourite[] = []
    let favouritesError = false
    try { favourites = readPreferences(context.storage.read({ version: 1, favourites: [] })).favourites }
    catch { favouritesError = true }
    const results: ConnectionResult[] = connections.map(connection => ({
      connection,
      snapshot: snapshots.get(connection.id),
      ...(connection.status !== 'connected' ? { error: connection.status === 'disconnected'
        ? 'Reconnect in Customize to search these repositories.' : 'The repository data source is unavailable.' } : {}),
    }))
    let finished = false

    function response(): SearchResponse {
      const available = selected()
      const items: SearchItem[] = []
      const errors: string[] = []
      for (const result of results) {
        const { connection, snapshot } = result
        // A later connection completion must never reintroduce another account's old data.
        if (!available.some(value => value.id === connection.id && value.sourceId === connection.sourceId && value.revision === connection.revision && value.status === connection.status)) continue
        if (result.error) errors.push(`${connection.name}: ${result.error}`)
        if (connection.status !== 'connected') continue
        if (favouritesError) errors.push(`${connection.name}: Saved favourites could not be read. Their data has been retained.`)
        const repositories = new Map(snapshot?.activity.repositories.map(repository => [repository.id, repository]) ?? [])
        for (const favourite of favourites) {
          if (favourite.connectionId === connection.id && favourite.sourceId === connection.sourceId && favourite.connectionRevision === connection.revision && !repositories.has(favourite.repository.id)) repositories.set(favourite.repository.id, favourite.repository)
        }
        for (const repository of repositories.values()) items.push({
          id: favouriteKey(connection.id, repository.id),
          title: repository.name.slice(0, 4096),
          description: `${repository.fullName} · ${connection.name}`.slice(0, 8192),
          keywords: [repository.fullName, connection.name, repositorySourceKinds[connection.sourceId], ...(repository.branch ? [repository.branch] : []), ...(repository.remoteUrl ? [repository.remoteUrl] : [])].map(value => value.slice(0, 4096)),
          ...(repository.remoteUrl ? { url: repository.remoteUrl } : {}),
        })
      }
      return { items, ...(errors.length ? { error: errors.join(' ').slice(0, 4000) } : {}) }
    }
    function publish() {
      if (finished || signal.aborted || !request.onUpdate) return
      // A consumer's callback must not turn a usable provider response into a failure.
      try { request.onUpdate(response()) } catch { /* The host owns consumer errors. */ }
    }

    try {
      // Another view in this tab may already have usable data; favourites are also immediately searchable.
      if (snapshots.size || favourites.length || results.some(result => result.error) || favouritesError) publish()
      await Promise.all(results.map(async result => {
        const { connection } = result
        if (connection.status !== 'connected') return
        const accept = (value: QueryResult) => {
          if (finished || signal.aborted || !current(connection) || value.data === undefined) return false
          const activity = parseRepositoryActivity(value.data)
          if (activity.kind !== repositorySourceKinds[connection.sourceId]) throw new Error('Unexpected repository source kind.')
          const snapshot = { sourceId: connection.sourceId, revision: connection.revision, activity, fetchedAt: value.fetchedAt }
          result.snapshot = snapshot
          snapshots.set(connection.id, snapshot)
          return true
        }
        try {
          const value = await context.query(connection.id, 'repository-activity', {}, {
            signal, refresh: request.refresh, seenAt: result.snapshot?.fetchedAt,
            onStale: value => {
              try { if (accept(value)) publish() } catch { /* Keep any earlier valid snapshot until the query completes. */ }
            },
          })
          signal.throwIfAborted()
          accept(value)
          if (value.error || value.status === 'error' || value.data === undefined) {
            result.error = `Repository data could not be refreshed.${result.snapshot ? ' Showing the last available repositories.' : ''}`
          }
        } catch {
          signal.throwIfAborted()
          result.error = `Repository data could not be read.${result.snapshot ? ' Showing the last available repositories.' : ''}`
        }
        publish()
      }))
      signal.throwIfAborted()
      return response()
    } finally { finished = true }
  }
}
