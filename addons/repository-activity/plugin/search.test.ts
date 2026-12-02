import { describe, expect, it, vi } from 'vitest'
import type { Json, PluginContext, QueryResult, SafeConnection, SearchRequest, SearchResponse } from '../../../src/plugins/sdk'
import type { ActivityKind, RepositoryActivity } from '../shared/activity'
import { createRepositorySearch } from './search'

function connection(id: string, sourceId = 'github.repositories'): SafeConnection {
  return { id, sourceId, name: id, revision: 1, status: 'connected' }
}
function activity(kind: ActivityKind, name = 'frogpond', remoteUrl: string | null = 'https://github.com/tom/frogpond'): RepositoryActivity {
  return {
    version: 1, kind, scannedAt: '2026-12-01T12:00:00Z', notices: [],
    repositories: [{ id: 'same-id', name, fullName: `tom/${name}`, remoteUrl, localPath: kind === 'local' ? '/projects/frogpond' : null, lastActivityAt: null, lastCommitAt: null, branch: kind === 'local' ? 'main' : null, dirty: null }],
  }
}
function setup(initial: SafeConnection[], saved: Json = { version: 1, favourites: [] }) {
  let connections = initial
  const query = vi.fn<PluginContext['query']>()
  const controller = new AbortController()
  const write = vi.fn()
  const context: PluginContext = {
    id: 'repository.activity', signal: controller.signal,
    storage: { read: fallback => structuredClone(saved) as typeof fallback, write, subscribe: () => () => {} },
    connections: { list: () => connections, subscribe: () => () => {} },
    query, openPanel: vi.fn(), reportError: vi.fn(),
  }
  const search = createRepositorySearch(context)
  return { query, write, controller, update(next: SafeConnection[]) { connections = next }, search: (refresh = false, signal = new AbortController().signal, onUpdate?: SearchRequest['onUpdate']) => search({ signal, refresh, onUpdate }) }
}
function result(id: string, data: RepositoryActivity): QueryResult { return { connectionId: id, status: 'fresh', data, fetchedAt: 100 } }

describe('Repositories search provider', () => {
  it('searches selected connections before any view is mounted and namespaces identical repository IDs', async () => {
    const state = setup([connection('work'), connection('personal'), connection('disk', 'local.repositories'), connection('unrelated', 'other.source')])
    state.query.mockImplementation(async id => result(id, activity(id === 'disk' ? 'local' : 'github', 'frogpond', id === 'disk' ? null : undefined)))
    const response = await state.search()
    expect(response.items.map(item => item.id)).toEqual(['["work","same-id"]', '["personal","same-id"]', '["disk","same-id"]'])
    expect(response.items[0]).toMatchObject({ title: 'frogpond', description: 'tom/frogpond · work', url: 'https://github.com/tom/frogpond' })
    expect(response.items[2]?.url).toBeUndefined()
    expect(state.query).toHaveBeenCalledTimes(3)
    expect(state.query).toHaveBeenCalledWith('work', 'repository-activity', {}, expect.objectContaining({ signal: expect.any(AbortSignal), refresh: false }))
    expect(state.write).not.toHaveBeenCalled()
  })

  it('publishes cached repositories and valid favourites before a slow refresh finishes', async () => {
    const favourite = activity('github', 'favourite').repositories[0]!
    const state = setup([connection('work')], { version: 1, favourites: [{ connectionId: 'work', sourceId: 'github.repositories', connectionRevision: 1, repository: { ...favourite, id: 'favourite-id' } }] })
    const updates = vi.fn<(response: SearchResponse | SearchResponse['items']) => void>()
    let finish!: (value: QueryResult) => void
    let stale!: NonNullable<Parameters<PluginContext['query']>[3]>['onStale']
    state.query.mockImplementation((id, _capability, _params, options) => {
      stale = options?.onStale
      stale?.({ ...result(id, activity('github', 'cached')), status: 'stale' })
      return new Promise(resolve => { finish = resolve })
    })
    const pending = state.search(false, undefined, updates)
    expect(updates.mock.lastCall?.[0]).toMatchObject({ items: [{ title: 'cached' }, { title: 'favourite' }] })
    finish(result('work', activity('github', 'fresh')))
    expect((await pending).items.map(item => item.title)).toEqual(['fresh', 'favourite'])
    const count = updates.mock.calls.length
    stale?.({ ...result('work', activity('github', 'late')), status: 'stale' })
    expect(updates).toHaveBeenCalledTimes(count)
  })

  it('publishes a fast connection without waiting for a slow connection', async () => {
    const state = setup([connection('fast'), connection('slow')])
    const updates = vi.fn<(response: SearchResponse | SearchResponse['items']) => void>()
    const finish = new Map<string, (value: QueryResult) => void>()
    state.query.mockImplementation(id => new Promise(resolve => { finish.set(id, resolve) }))
    let settled = false
    const pending = state.search(false, undefined, updates).then(response => { settled = true; return response })
    finish.get('fast')!(result('fast', activity('github', 'ready')))
    await vi.waitFor(() => expect(updates.mock.lastCall?.[0]).toMatchObject({ items: [{ title: 'ready' }] }))
    expect(settled).toBe(false)
    finish.get('slow')!({ connectionId: 'slow', status: 'error' })
    const response = await pending
    expect(response.items).toHaveLength(1)
    expect(response.error).toContain('slow')
  })

  it('never republishes cached data from a disconnected or reconfigured connection', async () => {
    const state = setup([connection('work'), connection('personal')])
    state.query.mockImplementation(async id => result(id, activity('github', id)))
    await state.search()
    const updates = vi.fn<(response: SearchResponse | SearchResponse['items']) => void>()
    const finish = new Map<string, (value: QueryResult) => void>()
    let workStale!: NonNullable<Parameters<PluginContext['query']>[3]>['onStale']
    state.query.mockImplementation((id, _capability, _params, options) => {
      if (id === 'work') workStale = options?.onStale
      return new Promise(resolve => { finish.set(id, resolve) })
    })
    const pending = state.search(false, undefined, updates)
    updates.mockClear()
    state.update([{ ...connection('work'), status: 'disconnected' }, { ...connection('personal'), revision: 2 }])
    workStale?.({ ...result('work', activity('github', 'obsolete')), status: 'stale' })
    expect(updates).not.toHaveBeenCalled()
    finish.get('work')!(result('work', activity('github', 'obsolete')))
    finish.get('personal')!(result('personal', activity('github', 'obsolete')))
    expect((await pending).items).toEqual([])
    for (const [update] of updates.mock.calls) expect(update).toMatchObject({ items: [] })
  })

  it('stops publishing after cancellation even when a query ignores its signal', async () => {
    const state = setup([connection('work')])
    const updates = vi.fn<(response: SearchResponse | SearchResponse['items']) => void>()
    let finish!: (value: QueryResult) => void
    let stale!: NonNullable<Parameters<PluginContext['query']>[3]>['onStale']
    state.query.mockImplementation((_id, _capability, _params, options) => {
      stale = options?.onStale
      return new Promise(resolve => { finish = resolve })
    })
    const pending = state.search(false, undefined, updates)
    state.controller.abort()
    stale?.({ ...result('work', activity('github')), status: 'stale' })
    finish(result('work', activity('github')))
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(updates).not.toHaveBeenCalled()
  })

  it('isolates failures, retains a valid stale response, and reuses its refresh timestamp', async () => {
    const state = setup([connection('work'), connection('broken')])
    state.query.mockImplementation(async id => {
      if (id === 'broken') return { connectionId: id, status: 'error', error: 'provider credentials should not appear' }
      return result(id, activity('github'))
    })
    expect((await state.search()).items).toHaveLength(1)
    state.query.mockImplementation(async (id, _capability, _params, options) => {
      if (id === 'work') options?.onStale?.({ ...result(id, activity('github')), status: 'stale' })
      return { connectionId: id, status: 'error', error: 'provider credentials should not appear' }
    })
    const response = await state.search(true)
    expect(response.items).toHaveLength(1)
    expect(response.error).toContain('Showing the last available repositories')
    expect(response.error).toContain('broken')
    expect(response.error).not.toContain('credentials')
    expect(state.query).toHaveBeenLastCalledWith('broken', 'repository-activity', {}, expect.objectContaining({ refresh: true }))
    expect([...state.query.mock.calls].reverse().find(call => call[0] === 'work')?.[3]?.seenAt).toBe(100)
  })

  it('rejects mismatched source kinds and malformed payloads without hiding another connection', async () => {
    const state = setup([connection('work'), connection('wrong-kind'), connection('malformed')])
    state.query.mockImplementation(async id => id === 'malformed'
      ? { connectionId: id, status: 'fresh', data: { version: 99 } }
      : result(id, activity(id === 'wrong-kind' ? 'local' : 'github')))
    const response = await state.search()
    expect(response.items).toHaveLength(1)
    expect(response.error).toContain('wrong-kind')
    expect(response.error).toContain('malformed')
  })

  it('includes saved favourites outside recent results only for an unchanged selected connection', async () => {
    const favourite = activity('github', 'favourite').repositories[0]!
    const state = setup([connection('work')], { version: 1, favourites: [{ connectionId: 'work', sourceId: 'github.repositories', connectionRevision: 1, repository: { ...favourite, id: 'favourite-id' } }] })
    state.query.mockImplementation(async id => result(id, activity('github')))
    expect((await state.search()).items.map(item => item.title)).toEqual(['frogpond', 'favourite'])
    state.update([{ ...connection('work'), revision: 2 }])
    expect((await state.search()).items.map(item => item.title)).toEqual(['frogpond'])
    state.update([])
    expect((await state.search()).items).toEqual([])
  })

  it('drops stale repositories after reconfiguration or disconnect and does not query unavailable connections', async () => {
    const state = setup([connection('work')])
    state.query.mockImplementation(async id => result(id, activity('github')))
    await state.search()
    state.query.mockImplementation(async id => ({ connectionId: id, status: 'error' }))
    state.update([{ ...connection('work'), revision: 2 }])
    expect((await state.search()).items).toEqual([])
    state.query.mockClear()
    state.update([{ ...connection('work'), status: 'disconnected' }, { ...connection('missing'), status: 'unavailable' }])
    const response = await state.search()
    expect(response.items).toEqual([])
    expect(response.error).toContain('Reconnect in Customize')
    expect(response.error).toContain('data source is unavailable')
    expect(state.query).not.toHaveBeenCalled()
  })

  it('ignores an in-flight response after connection selection changes and rejects cancellation', async () => {
    const state = setup([connection('work')])
    let finish!: (value: QueryResult) => void
    state.query.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const pending = state.search()
    state.update([])
    finish(result('work', activity('github')))
    expect((await pending).items).toEqual([])
    state.controller.abort()
    await expect(state.search()).rejects.toMatchObject({ name: 'AbortError' })
  })
})
