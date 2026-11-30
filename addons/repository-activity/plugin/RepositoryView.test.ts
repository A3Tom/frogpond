import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Json, PluginContext, QueryResult, SafeConnection, ViewContext } from '../../../src/plugins/sdk'
import type { ActivityKind, RepositoryActivity } from '../shared/activity'
import RepositoryView from './RepositoryView.vue'
import { readPreferences } from './favourites'

let wrapper: VueWrapper | undefined
let attachedContainer: HTMLElement | undefined
afterEach(() => { wrapper?.unmount(); wrapper = undefined; attachedContainer?.remove(); attachedContainer = undefined })

function connection(id: string, sourceId: string, name = id): SafeConnection {
  return { id, sourceId, name, revision: 1, status: 'connected' }
}

function activity(kind: ActivityKind, name: string, date = '2026-11-28T12:00:00Z'): RepositoryActivity {
  return {
    version: 1, kind, scannedAt: '2026-11-28T13:00:00Z', notices: [],
    repositories: [{ id: 'same-repository-id', name, fullName: `tom/${name}`, remoteUrl: kind === 'azure' ? `https://dev.azure.com/team/project/_git/${name}` : `https://github.com/tom/${name}`, localPath: kind === 'local' ? `/projects/${name}` : null, lastActivityAt: date, lastCommitAt: date, branch: kind === 'local' ? 'main' : null, dirty: kind === 'local' ? true : null }],
  }
}

function setup(initial: SafeConnection[], initialSaved?: Json) {
  let connections = initial
  let notify = () => {}
  let notifyStorage = () => {}
  let saved = initialSaved
  const unsubscribeStorage = vi.fn(() => { notifyStorage = () => {} })
  const write = vi.fn((value: Json) => { saved = structuredClone(value); notifyStorage() })
  const unsubscribe = vi.fn()
  const controller = new AbortController()
  const query = vi.fn<PluginContext['query']>()
  const context: PluginContext = {
    id: 'repository.activity', signal: controller.signal,
    storage: { read: fallback => structuredClone(saved === undefined ? fallback : saved) as typeof fallback, write, subscribe: listener => { notifyStorage = listener; return unsubscribeStorage } },
    connections: { list: () => connections, subscribe: listener => { notify = listener; return unsubscribe } },
    query, openPanel: vi.fn(), reportError: vi.fn(),
  }
  const view: ViewContext = { kind: 'panel', signal: controller.signal, reportError: vi.fn() }
  return {
    context, view, query, unsubscribe, unsubscribeStorage, write,
    saved: () => saved,
    updateStorage(value: Json) { saved = structuredClone(value); notifyStorage() },
    update(next: SafeConnection[]) { connections = next; notify() },
    open(attachTo?: HTMLElement) { wrapper = mount(RepositoryView, { props: { context, view }, ...(attachTo ? { attachTo } : {}) }); return wrapper },
  }
}

function result(connectionId: string, data: RepositoryActivity, status: QueryResult['status'] = 'fresh'): QueryResult {
  return { connectionId, data, status, fetchedAt: 1234 }
}

function preferences(items: { connection: SafeConnection; activity: RepositoryActivity }[]): Json {
  return {
    version: 1,
    favourites: items.map(item => ({
      connectionId: item.connection.id,
      sourceId: item.connection.sourceId,
      connectionRevision: item.connection.revision,
      repository: item.activity.repositories[0]!,
    })),
  }
}

function names(view: VueWrapper, selector: string): string[] {
  return view.findAll(`${selector} .ra-name`).map(row => row.text())
}

describe('repository drawer consumer', () => {
  it('only offers source filters for selected connections and resets a removed source filter', async () => {
    const disk = connection('disk', 'local.repositories')
    const azure = connection('azure', 'azure.devops')
    const anotherAzure: SafeConnection = { ...connection('other-azure', 'azure.devops'), status: 'disconnected' }
    const state = setup([disk])
    state.query.mockImplementation(async id => result(id, activity(id === 'disk' ? 'local' : 'azure', id)))
    const view = state.open()
    const filters = () => view.findAll('.ra-filters button')
    await flushPromises()
    expect(filters().map(button => button.text())).toEqual(['All', 'Local'])

    state.update([disk, azure, anotherAzure])
    await flushPromises()
    expect(filters().map(button => button.text())).toEqual(['All', 'Local', 'Azure DevOps'])
    await filters()[2]!.trigger('click')
    expect(names(view, '.ra-recent')).toEqual(['azure'])

    state.update([disk, anotherAzure])
    await flushPromises()
    expect(filters()[2]!.attributes('aria-pressed')).toBe('true')
    expect(view.text()).toContain('Reconnect in Customize')
    expect(names(view, '.ra-recent')).toEqual([])

    state.update([disk])
    await flushPromises()
    expect(filters().map(button => button.text())).toEqual(['All', 'Local'])
    expect(filters()[0]!.attributes('aria-pressed')).toBe('true')
    expect(names(view, '.ra-recent')).toEqual(['disk'])
  })

  it('keeps unavailable configured sources visible without treating unknown sources as GitHub', async () => {
    const unavailable: SafeConnection = { ...connection('work', 'azure.devops'), status: 'unavailable' }
    const state = setup([unavailable, connection('unknown', 'future.source')])
    const view = state.open()
    await flushPromises()
    expect(view.findAll('.ra-filters button').map(button => button.text())).toEqual(['All', 'Azure DevOps'])
    expect(view.text()).toContain('The data source is unavailable')
    expect(view.text()).not.toContain('unknown')
    expect(state.query).not.toHaveBeenCalled()

    state.update([connection('unknown', 'future.source')])
    await flushPromises()
    expect(view.findAll('.ra-filters button').map(button => button.text())).toEqual(['All'])
    expect(view.text()).toContain('Create a Local repositories, GitHub repositories, or Azure DevOps connection')
    expect(state.query).not.toHaveBeenCalled()
  })

  it('keeps Azure favourites and snapshots under the Azure source identity', async () => {
    const azure = connection('work', 'azure.devops')
    const github = connection('personal', 'github.repositories')
    const azureActivity = activity('azure', 'azure-project')
    const state = setup([azure, github])
    state.query.mockImplementation(async id => result(id, id === 'work' ? azureActivity : activity('github', 'github-project')))
    let view = state.open()
    await flushPromises()
    expect(view.get('[aria-label="Open azure-project on Azure DevOps"]').attributes('href')).toBe('https://dev.azure.com/team/project/_git/azure-project')
    await view.get('[aria-label="Favourite azure-project"]').trigger('click')
    expect(readPreferences(state.saved()).favourites[0]).toMatchObject({ connectionId: 'work', sourceId: 'azure.devops', connectionRevision: 1 })
    expect(names(view, '.ra-favourites')).toEqual(['azure-project'])
    expect(names(view, '.ra-recent')).toEqual(['github-project'])

    view.unmount()
    state.query.mockImplementation(async id => result(id, id === 'work' ? { ...azureActivity, repositories: [] } : activity('github', 'github-project')))
    view = state.open()
    await flushPromises()
    await view.findAll('.ra-filters button').find(button => button.text() === 'Azure DevOps')!.trigger('click')
    expect(names(view, '.ra-favourites')).toEqual(['azure-project'])
    expect(view.get('.ra-favourites .ra-stale').text()).toBe('Saved activity')
    expect(names(view, '.ra-recent')).toEqual([])
    await view.get('[aria-label="Unfavourite azure-project"]').trigger('click')
    expect(readPreferences(state.saved()).favourites).toEqual([])
  })

  it('rejects activity from a different source and shows notices for the visible source', async () => {
    const state = setup([connection('disk', 'local.repositories'), connection('work', 'azure.devops')])
    const azureActivity = { ...activity('azure', 'azure-project'), notices: ['Some commit dates could not be read.'] }
    state.query.mockImplementation(async id => result(id, id === 'work' ? azureActivity : activity('github', 'wrong-source')))
    const view = state.open()
    await flushPromises()
    expect(names(view, '.ra-recent')).toEqual(['azure-project'])
    expect(view.text()).toContain('unsupported repository data format')
    expect(view.get('.ra-notices').text()).toContain('work: Some commit dates could not be read.')
    await view.findAll('.ra-filters button').find(button => button.text() === 'Local')!.trigger('click')
    expect(view.find('.ra-notices').exists()).toBe(false)
    expect(state.view.reportError).not.toHaveBeenCalled()
  })

  it('sorts multiple connections without merging repository IDs and filters locally', async () => {
    const state = setup([
      connection('work', 'github.repositories', 'Work account'),
      connection('personal', 'github.repositories', 'Personal account'),
      connection('disk', 'local.repositories', 'This computer'),
    ])
    state.query.mockImplementation(async id => result(id,
      id === 'disk' ? activity('local', 'local-project', '2026-11-28T12:30:00Z') :
        activity('github', id, id === 'work' ? '2026-11-28T11:00:00Z' : '2026-11-28T12:00:00Z')))
    const view = state.open()
    await flushPromises()
    expect(view.findAll('.ra-name').map(row => row.text())).toEqual(['local-project', 'personal', 'work'])
    expect(view.text()).toContain('Uncommitted changes')
    await view.findAll('.ra-filters button')[1]!.trigger('click')
    expect(view.findAll('.ra-name').map(row => row.text())).toEqual(['local-project'])
    await view.findAll('.ra-filters button')[0]!.trigger('click')
    await view.get('input[type="search"]').setValue('work account')
    expect(view.findAll('.ra-name').map(row => row.text())).toEqual(['work'])
    expect(state.query).toHaveBeenCalledTimes(3)
  })

  it('retains usable stale activity when refresh fails while showing another connection failure', async () => {
    const state = setup([connection('disk', 'local.repositories'), connection('remote', 'github.repositories')])
    const staleData = activity('local', 'saved-project')
    state.query.mockImplementation(async (id, _capability, _params, options) => {
      if (id === 'remote') return { connectionId: id, status: 'error', error: 'GitHub is unavailable.' }
      if (!options?.refresh) return result(id, staleData)
      options.onStale?.(result(id, staleData, 'stale'))
      return { ...result(id, staleData, 'stale'), error: 'The local helper did not respond.' }
    })
    const view = state.open()
    await flushPromises()
    expect(view.text()).toContain('GitHub is unavailable.')
    expect(view.text()).toContain('saved-project')
    await view.get('.ra-refresh').trigger('click')
    await flushPromises()
    expect(view.text()).toContain('The local helper did not respond.')
    expect(view.text()).toContain('saved-project')
    expect(view.text()).toContain('Saved activity')
    expect(state.query.mock.calls[2]![3]?.seenAt).toBe(1234)
    expect(state.view.reportError).not.toHaveBeenCalled()
  })

  it('drops old connection revisions, ignores late reads, and releases requests and subscriptions', async () => {
    const original = connection('disk', 'local.repositories')
    const state = setup([original])
    let finishOld: (value: QueryResult) => void = () => {}
    state.query.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
    state.query.mockResolvedValueOnce(result('disk', activity('local', 'current-project')))
    const view = state.open()
    const oldSignal = state.query.mock.calls[0]![3]!.signal!
    state.update([{ ...original, revision: 2 }])
    await flushPromises()
    expect(oldSignal.aborted).toBe(true)
    expect(view.text()).toContain('current-project')
    finishOld(result('disk', activity('local', 'old-project')))
    await flushPromises()
    expect(view.text()).not.toContain('old-project')
    const currentSignal = state.query.mock.calls[1]![3]!.signal!
    view.unmount()
    wrapper = undefined
    expect(currentSignal.aborted).toBe(true)
    expect(state.unsubscribe).toHaveBeenCalledOnce()
    expect(state.unsubscribeStorage).toHaveBeenCalledOnce()
  })

  it('treats malformed or unsafe remote data as a recoverable connection error', async () => {
    const state = setup([connection('disk', 'local.repositories')])
    const bad = activity('local', 'unsafe')
    bad.repositories[0]!.remoteUrl = 'javascript:alert(1)'
    state.query.mockResolvedValue(result('disk', bad))
    const view = state.open()
    await flushPromises()
    expect(view.text()).toContain('unsupported repository data format')
    expect(view.findAll('.ra-name')).toHaveLength(0)
    expect(state.view.reportError).not.toHaveBeenCalled()
  })


  it('keeps favourites separate, preserves them on reopen, and restores recent chronology when unstarred', async () => {
    const state = setup([connection('older', 'local.repositories'), connection('newer', 'local.repositories')])
    state.query.mockImplementation(async id => result(id, activity('local', id,
      id === 'newer' ? '2026-11-28T12:00:00Z' : '2026-11-27T12:00:00Z')))
    let view = state.open()
    await flushPromises()
    expect(names(view, '.ra-recent')).toEqual(['newer', 'older'])
    await view.get('[aria-label="Favourite older"]').trigger('click')
    expect(names(view, '.ra-favourites')).toEqual(['older'])
    expect(names(view, '.ra-recent')).toEqual(['newer'])
    expect(readPreferences(state.saved()).favourites.map(item => item.connectionId)).toEqual(['older'])

    view.unmount()
    view = state.open()
    await flushPromises()
    expect(names(view, '.ra-favourites')).toEqual(['older'])
    await view.get('[aria-label="Unfavourite older"]').trigger('click')
    expect(names(view, '.ra-favourites')).toEqual([])
    expect(names(view, '.ra-recent')).toEqual(['newer', 'older'])
    expect(readPreferences(state.saved()).favourites).toEqual([])
  })

  it('keeps the same repository ID independent across selected connections', async () => {
    const state = setup([connection('work', 'github.repositories'), connection('personal', 'github.repositories')])
    state.query.mockImplementation(async id => result(id, activity('github', id)))
    const view = state.open()
    await flushPromises()
    await view.get('[aria-label="Favourite work"]').trigger('click')
    expect(names(view, '.ra-favourites')).toEqual(['work'])
    expect(names(view, '.ra-recent')).toEqual(['personal'])
    await view.get('[aria-label="Favourite personal"]').trigger('click')
    expect(names(view, '.ra-favourites')).toEqual(['work', 'personal'])
    expect(readPreferences(state.saved()).favourites).toHaveLength(2)
  })

  it('manually reorders filtered favourites without dropping hidden favourites or changing recent results', async () => {
    const initial = [connection('first', 'local.repositories'), connection('hidden', 'github.repositories'), connection('last', 'local.repositories')]
    const snapshots = initial.map(item => ({ connection: item, activity: activity(item.sourceId === 'local.repositories' ? 'local' : 'github', item.id) }))
    const state = setup(initial, preferences(snapshots))
    state.query.mockImplementation(async id => result(id, snapshots.find(item => item.connection.id === id)!.activity))
    const view = state.open()
    await flushPromises()
    await view.findAll('.ra-filters button')[1]!.trigger('click')
    await view.get('.ra-arrange').trigger('click')
    expect(view.get('[aria-label="Move first up"]').attributes('disabled')).toBeDefined()
    await view.get('[aria-label="Move last up"]').trigger('click')
    expect(names(view, '.ra-favourites')).toEqual(['last', 'first'])
    await view.findAll('.ra-filters button')[0]!.trigger('click')
    expect(names(view, '.ra-favourites')).toEqual(['last', 'first', 'hidden'])
    expect(readPreferences(state.saved()).favourites.map(item => item.connectionId)).toEqual(['last', 'first', 'hidden'])
    expect(names(view, '.ra-recent')).toEqual([])
    expect(state.query).toHaveBeenCalledTimes(3)
  })

  it('accepts drag ordering only for an active favourite drag', async () => {
    const first = connection('first', 'local.repositories')
    const last = connection('last', 'local.repositories')
    const snapshots = [first, last].map(item => ({ connection: item, activity: activity('local', item.id) }))
    const state = setup([first, last], preferences(snapshots))
    state.query.mockImplementation(async id => result(id, snapshots.find(item => item.connection.id === id)!.activity))
    const view = state.open()
    await flushPromises()
    let rows = view.findAll('.ra-favourites > li')
    expect(rows.every(row => row.attributes('draggable') === 'true')).toBe(true)
    expect(view.find('.ra-order-controls').exists()).toBe(false)
    await rows[1]!.trigger('drop')
    expect(state.write).not.toHaveBeenCalled()
    const dataTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn() }
    await rows[0]!.get('a.ra-entry-icon').trigger('dragstart', { dataTransfer })
    await rows[1]!.trigger('dragover', { dataTransfer })
    expect(rows[1]!.classes()).toContain('ra-repository--drop')
    await rows[1]!.trigger('drop', { dataTransfer })
    rows = view.findAll('.ra-favourites > li')
    expect(names(view, '.ra-favourites')).toEqual(['last', 'first'])
    expect(rows.every(row => !row.classes().includes('ra-repository--drop'))).toBe(true)
    expect(readPreferences(state.saved()).favourites.map(item => item.connectionId)).toEqual(['last', 'first'])
  })

  it('remembers independent collapsed sections without changing favourites or querying again', async () => {
    const first = connection('first', 'local.repositories')
    const last = connection('last', 'local.repositories')
    const firstActivity = activity('local', 'first')
    const state = setup([first, last], preferences([{ connection: first, activity: firstActivity }]))
    state.query.mockImplementation(async id => result(id, id === 'first' ? firstActivity : activity('local', 'last')))
    // Attach visibility checks: jsdom caches computed styles on detached nodes.
    attachedContainer = document.createElement('div')
    document.body.append(attachedContainer)
    let view = state.open(attachedContainer)
    await flushPromises()
    const toggle = (label: string) => view.findAll('.ra-section-toggle').find(button => button.text() === label)!
    const body = (label: string) => view.get(`[id="${toggle(label).attributes('aria-controls')}"]`)
    expect(toggle('Favourites').attributes('aria-expanded')).toBe('true')
    expect(toggle('Latest updated').attributes('aria-expanded')).toBe('true')
    expect(body('Favourites').isVisible()).toBe(true)
    expect(body('Latest updated').isVisible()).toBe(true)

    await toggle('Latest updated').trigger('click')
    expect(toggle('Latest updated').attributes('aria-expanded')).toBe('false')
    expect(body('Latest updated').isVisible()).toBe(false)
    expect(body('Favourites').isVisible()).toBe(true)
    expect(readPreferences(state.saved()).favourites.map(item => item.connectionId)).toEqual(['first'])
    // A favourite write must retain the independently saved collapse state.
    await view.get('[aria-label="Unfavourite first"]').trigger('click')
    expect(readPreferences(state.saved()).collapsed).toEqual({ favourites: false, recent: true })
    expect(readPreferences(state.saved()).favourites).toEqual([])
    await toggle('Favourites').trigger('click')
    expect(readPreferences(state.saved()).collapsed).toEqual({ favourites: true, recent: true })
    expect(state.query).toHaveBeenCalledTimes(2)

    view.unmount()
    view = state.open(attachedContainer)
    await flushPromises()
    expect(toggle('Favourites').attributes('aria-expanded')).toBe('false')
    expect(toggle('Latest updated').attributes('aria-expanded')).toBe('false')
    expect(body('Favourites').isVisible()).toBe(false)
    expect(body('Latest updated').isVisible()).toBe(false)
    await toggle('Latest updated').trigger('click')
    expect(body('Latest updated').isVisible()).toBe(true)
    expect(body('Favourites').isVisible()).toBe(false)
    expect(names(view, '.ra-recent')).toEqual(['first', 'last'])
    expect(state.query).toHaveBeenCalledTimes(4)
  })

  it('synchronizes collapsed sections from storage and keeps a failed save recoverable', async () => {
    const disk = connection('disk', 'local.repositories')
    const local = activity('local', 'project')
    const state = setup([disk])
    state.query.mockResolvedValue(result('disk', local))
    const view = state.open()
    await flushPromises()
    state.updateStorage({ version: 1, favourites: [], collapsed: { favourites: true, recent: false } })
    await flushPromises()
    const favourites = view.findAll('.ra-section-toggle')[0]!
    const recent = view.findAll('.ra-section-toggle')[1]!
    expect(favourites.attributes('aria-expanded')).toBe('false')
    expect(recent.attributes('aria-expanded')).toBe('true')
    state.write.mockImplementationOnce(() => { throw new Error('Storage is unavailable') })
    await recent.trigger('click')
    expect(recent.attributes('aria-expanded')).toBe('true')
    expect(view.get('[role="alert"]').text()).toContain('retained')
    expect(readPreferences(state.saved()).collapsed).toEqual({ favourites: true, recent: false })
    await recent.trigger('click')
    expect(recent.attributes('aria-expanded')).toBe('false')
    expect(readPreferences(state.saved()).collapsed).toEqual({ favourites: true, recent: true })
    expect(view.find('[role="alert"]').exists()).toBe(false)
    expect(state.query).toHaveBeenCalledOnce()
  })

  it('keeps focus visible when a star action moves the repository into a collapsed section', async () => {
    const state = setup([connection('disk', 'local.repositories')])
    state.query.mockResolvedValue(result('disk', activity('local', 'project')))
    const container = document.createElement('div')
    document.body.append(container)
    try {
      const view = state.open(container)
      await flushPromises()
      const [favourites, recent] = view.findAll('.ra-section-toggle')
      await favourites!.trigger('click')
      const add = view.get<HTMLButtonElement>('[aria-label="Favourite project"]')
      add.element.focus()
      await add.trigger('click')
      expect(document.activeElement).toBe(favourites!.element)
      await favourites!.trigger('click')
      await recent!.trigger('click')
      const remove = view.get<HTMLButtonElement>('[aria-label="Unfavourite project"]')
      remove.element.focus()
      await remove.trigger('click')
      expect(document.activeElement).toBe(recent!.element)
    } finally { container.remove() }
  })

  it('updates favourites from storage changes and retains unsupported preferences without overwriting them', async () => {
    const disk = connection('disk', 'local.repositories')
    const local = activity('local', 'project')
    const state = setup([disk])
    state.query.mockResolvedValue(result('disk', local))
    const view = state.open()
    await flushPromises()
    state.updateStorage(preferences([{ connection: disk, activity: local }]))
    await flushPromises()
    expect(names(view, '.ra-favourites')).toEqual(['project'])
    expect(names(view, '.ra-recent')).toEqual([])
    const unsupported = { version: 99, favourites: ['keep-me'], future: true }
    state.updateStorage(unsupported)
    await flushPromises()
    expect(view.get('[role="alert"]').text()).toContain('retained')
    expect(view.get('.ra-favourite').attributes('disabled')).toBeDefined()
    expect(state.write).not.toHaveBeenCalled()
    expect(state.saved()).toEqual(unsupported)
    state.updateStorage({ version: 1, favourites: [] })
    await flushPromises()
    expect(names(view, '.ra-favourites')).toEqual([])
    expect(names(view, '.ra-recent')).toEqual(['project'])
    expect(view.find('[role="alert"]').exists()).toBe(false)
    view.unmount()
    wrapper = undefined
    expect(state.unsubscribeStorage).toHaveBeenCalledOnce()
  })

  it('retains saved favourites beyond the recent result but hides snapshots for changed or absent connections', async () => {
    const disk = connection('disk', 'local.repositories')
    const local = activity('local', 'saved-project')
    const empty: RepositoryActivity = { ...local, repositories: [] }
    const state = setup([disk], preferences([{ connection: disk, activity: local }]))
    state.query.mockResolvedValue(result('disk', empty))
    const view = state.open()
    await flushPromises()
    expect(names(view, '.ra-favourites')).toEqual(['saved-project'])
    expect(view.get('.ra-favourites .ra-stale').text()).toBe('Saved activity')
    state.update([{ ...disk, revision: 2 }])
    await flushPromises()
    expect(names(view, '.ra-favourites')).toEqual([])
    state.query.mockResolvedValue(result('disk', local))
    await view.get('.ra-refresh').trigger('click')
    await flushPromises()
    expect(names(view, '.ra-favourites')).toEqual(['saved-project'])
    expect(view.find('.ra-favourites .ra-stale').exists()).toBe(false)
    state.update([{ ...disk, status: 'disconnected' }])
    await flushPromises()
    expect(names(view, '.ra-favourites')).toEqual([])
    state.update([])
    await flushPromises()
    expect(names(view, '.ra-favourites')).toEqual([])
    expect(readPreferences(state.saved()).favourites).toHaveLength(1)
  })
})
