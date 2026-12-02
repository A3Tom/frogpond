import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InstalledPlugin, PluginContext, SearchItem, SearchProviderResult, SearchRequest, SearchResponse, ViewContext } from '../src/plugins/sdk'

const modules = vi.hoisted(() => ({ loadCatalog: vi.fn(), importPackage: vi.fn() }))
vi.mock('../src/plugins/catalog', () => ({ ...modules, loadSource: vi.fn(), packageUrl: () => 'http://localhost/plugin.css' }))
import { createPluginRuntime } from '../src/plugins/runtime'
import { PREFIX, readRecord, writeRecord } from '../src/plugins/records'

const provider: InstalledPlugin = {
  id: 'test.links', name: 'Links', kind: 'plugin', version: '1', apiVersion: 1,
  entry: 'index.js', path: 'addons/test.links/', revision: 'one', searchable: true,
  views: { panel: { sizes: ['regular'], positions: ['left'] } },
}
const repositories: InstalledPlugin = { ...provider, id: 'test.repositories', name: 'Repositories' }
const finder: InstalledPlugin = { ...provider, id: 'test.finder', name: 'Finder', searchable: undefined }
const contexts = new Map<string, PluginContext>()
const handlers = new Map<string, (request: SearchRequest) => SearchItem[] | SearchResponse | Promise<SearchItem[] | SearchResponse>>()
let runtime: ReturnType<typeof createPluginRuntime>

beforeEach(() => {
  localStorage.clear(); contexts.clear(); handlers.clear()
  modules.loadCatalog.mockResolvedValue({ version: 1, packages: [provider, repositories, finder] })
  modules.importPackage.mockReset().mockImplementation(async (metadata: InstalledPlugin) => ({
    createPlugin(context: PluginContext) {
      contexts.set(context.id, context)
      return { panel: () => () => {}, ...(metadata.searchable ? { search: (request: SearchRequest) => handlers.get(context.id)?.(request) ?? [] } : {}) }
    },
  }))
  runtime = createPluginRuntime()
})
afterEach(() => runtime.dispose())

async function openFinder() {
  await runtime.initialize()
  runtime.updatePreferences(finder.id, { enabled: true })
  await runtime.mount(finder.id, 'panel', document.createElement('div'), new AbortController().signal)
  return contexts.get(finder.id)!.search!
}

describe('cross-plugin search', () => {
  it('normalizes shortcuts, rejects enabled collisions, and retains unsupported saved shortcuts', async () => {
    await runtime.initialize()
    runtime.updatePreferences(finder.id, { enabled: true, hotkey: 'mod + k' })
    expect(readRecord(`preferences.${finder.id}`)).toMatchObject({ hotkey: 'Mod+K', enabled: true })
    runtime.updatePreferences(provider.id, { hotkey: 'Ctrl+K' })
    expect(runtime.preferences[provider.id]).toMatchObject({ hotkey: 'Ctrl+K', enabled: false })
    runtime.updatePreferences(provider.id, { enabled: true })
    expect(runtime.issues[provider.id]).toContain('already used')
    expect(runtime.preferences[provider.id]?.enabled).toBe(false)
    runtime.updatePreferences(provider.id, { enabled: true, hotkey: 'Alt+K' })
    expect(runtime.preferences[provider.id]?.enabled).toBe(true)
    expect(runtime.issues[provider.id]).toBeUndefined()

    writeRecord(`preferences.${provider.id}`, { ...runtime.preferences[provider.id], hotkey: 'Unsupported+K' })
    const retained = localStorage.getItem(PREFIX + `preferences.${provider.id}`)
    expect(runtime.preferences[provider.id]?.enabled).toBe(false)
    expect(runtime.issues[provider.id]).toContain('retained')
    runtime.updatePreferences(provider.id, { hotkey: '' })
    expect(localStorage.getItem(PREFIX + `preferences.${provider.id}`)).toBe(retained)
  })

  it('lists enabled providers and activates only selected providers without opening their views', async () => {
    const search = await openFinder()
    const links = vi.fn(() => [{ id: 'frogpond', title: 'Frogpond link', url: 'https://frogpond.test' }])
    const repos = vi.fn(() => [{ id: 'work:frogpond', title: 'Frogpond repo' }])
    handlers.set(provider.id, links); handlers.set(repositories.id, repos)
    runtime.updatePreferences(provider.id, { enabled: true })
    runtime.updatePreferences(repositories.id, { enabled: true })
    expect(search.list()).toEqual([{ id: provider.id, name: 'Links' }, { id: repositories.id, name: 'Repositories' }])
    expect(contexts.has(provider.id)).toBe(false)
    expect(contexts.has(repositories.id)).toBe(false)
    const open = vi.fn()
    runtime.setPanelHandler(open)
    expect(await search.query([repositories.id, repositories.id])).toEqual([
      { providerId: repositories.id, items: [{ id: 'work:frogpond', title: 'Frogpond repo' }] },
    ])
    expect(links).not.toHaveBeenCalled()
    expect(repos).toHaveBeenCalledOnce()
    expect(open).not.toHaveBeenCalled()
    search.open(repositories.id)
    expect(open).toHaveBeenCalledWith(repositories.id)
    runtime.updatePreferences(repositories.id, { hidden: true })
    expect(search.list()).toEqual([{ id: provider.id, name: 'Links' }])
    expect(await search.query([repositories.id])).toMatchObject([{ providerId: repositories.id, items: [], error: expect.stringContaining('disabled') }])
    search.open(repositories.id)
    expect(open).toHaveBeenCalledOnce()
  })

  it('validates and detaches snapshots while retaining partial provider errors and isolating failures', async () => {
    const search = await openFinder()
    const items: SearchItem[] = [{ id: 'one', title: 'Frogpond', keywords: ['pond'], url: 'https://frogpond.test' }]
    handlers.set(provider.id, () => ({ items, error: 'One connection is unavailable; showing saved results.' }))
    handlers.set(repositories.id, () => { throw new Error('Repositories are temporarily unavailable.') })
    runtime.updatePreferences(provider.id, { enabled: true }); runtime.updatePreferences(repositories.id, { enabled: true })
    const result = await search.query([provider.id, repositories.id])
    expect(result).toEqual([
      { providerId: provider.id, items: [{ ...items[0], url: 'https://frogpond.test/' }], error: 'One connection is unavailable; showing saved results.' },
      { providerId: repositories.id, items: [], error: 'Repositories are temporarily unavailable.' },
    ])
    result[0]!.items[0]!.keywords!.push('changed')
    expect(items[0]!.keywords).toEqual(['pond'])
    expect(runtime.issues[repositories.id]).toBeUndefined()
    const localId = JSON.stringify(['work', `/repos/${'nested/'.repeat(200)}frogpond`])
    handlers.set(provider.id, () => [{ id: localId, title: 'Frogpond local repository' }])
    expect(await search.query([provider.id])).toEqual([{ providerId: provider.id, items: [{ id: localId, title: 'Frogpond local repository' }] }])
    handlers.set(provider.id, () => [{ id: 'bad', title: 'Executable link', url: 'javascript:alert(1)' }])
    expect(await search.query([provider.id])).toMatchObject([{ items: [], error: expect.stringContaining('unsupported search data') }])
    handlers.set(provider.id, () => [{ id: 'duplicate', title: 'One' }, { id: 'duplicate', title: 'Two' }])
    expect(await search.query([provider.id])).toMatchObject([{ items: [], error: expect.stringContaining('unsupported search data') }])
  })

  it('delivers fast providers and intermediate snapshots before slow providers finish, without sharing mutable data', async () => {
    const search = await openFinder()
    let request: SearchRequest | undefined
    let finish: (response: SearchResponse) => void = () => {}
    handlers.set(provider.id, () => [{ id: 'link', title: 'Fast link' }])
    handlers.set(repositories.id, value => {
      request = value
      return new Promise(resolve => { finish = resolve })
    })
    runtime.updatePreferences(provider.id, { enabled: true }); runtime.updatePreferences(repositories.id, { enabled: true })
    const snapshots: SearchProviderResult[] = []
    const onUpdate = vi.fn((result: SearchProviderResult) => {
      snapshots.push(structuredClone(result))
      result.items[0]!.title = 'Changed by consumer'
      throw new Error('Consumer callback failed')
    })
    let settled = false
    const pending = search.query([repositories.id, provider.id], { onUpdate }).then(result => { settled = true; return result })
    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledOnce())
    expect(snapshots).toEqual([{ providerId: provider.id, items: [{ id: 'link', title: 'Fast link' }] }])
    expect(settled).toBe(false)
    const cached: SearchResponse = { items: [{ id: 'repo', title: 'Cached repo', keywords: ['pond'] }] }
    request!.onUpdate?.(cached)
    cached.items[0]!.keywords!.push('Changed by provider')
    expect(snapshots[1]).toEqual({ providerId: repositories.id, items: [{ id: 'repo', title: 'Cached repo', keywords: ['pond'] }] })
    finish({ items: [{ id: 'repo', title: 'Fresh repo' }] })
    expect(await pending).toEqual([
      { providerId: repositories.id, items: [{ id: 'repo', title: 'Fresh repo' }] },
      { providerId: provider.id, items: [{ id: 'link', title: 'Fast link' }] },
    ])
    expect(snapshots[2]).toEqual({ providerId: repositories.id, items: [{ id: 'repo', title: 'Fresh repo' }] })
    request!.onUpdate?.([{ id: 'late', title: 'Late update' }])
    expect(onUpdate).toHaveBeenCalledTimes(3)
  })

  it('turns malformed intermediate snapshots into a provider error without throwing through its callback', async () => {
    const search = await openFinder()
    let request: SearchRequest | undefined
    handlers.set(provider.id, value => { request = value; return new Promise(() => {}) })
    handlers.set(repositories.id, () => [{ id: 'repo', title: 'Usable repo' }])
    runtime.updatePreferences(provider.id, { enabled: true }); runtime.updatePreferences(repositories.id, { enabled: true })
    const onUpdate = vi.fn()
    const pending = search.query([provider.id, repositories.id], { onUpdate })
    await vi.waitFor(() => expect(request).toBeDefined())
    expect(() => request!.onUpdate?.([{ id: 'bad', title: 'Executable link', url: 'javascript:alert(1)' }])).not.toThrow()
    expect(await pending).toEqual([
      { providerId: provider.id, items: [], error: expect.stringContaining('unsupported search data') },
      { providerId: repositories.id, items: [{ id: 'repo', title: 'Usable repo' }] },
    ])
    expect(request!.signal.aborted).toBe(true)
    expect(onUpdate).toHaveBeenCalledTimes(2)
    request!.onUpdate?.([{ id: 'late', title: 'Late update' }])
    expect(onUpdate).toHaveBeenCalledTimes(2)
    expect(runtime.issues[provider.id]).toBeUndefined()
  })

  it('forwards refresh, cancels ignored requests, and prevents results from a disabled provider', async () => {
    const search = await openFinder()
    let finish: (items: SearchItem[]) => void = () => {}
    let request: SearchRequest | undefined
    handlers.set(provider.id, value => {
      request = value
      return new Promise(resolve => { finish = resolve })
    })
    runtime.updatePreferences(provider.id, { enabled: true })
    const controller = new AbortController()
    const onUpdate = vi.fn()
    const cancelled = search.query([provider.id], { signal: controller.signal, refresh: true, onUpdate })
    await vi.waitFor(() => expect(request?.refresh).toBe(true))
    request!.onUpdate?.([{ id: 'cached', title: 'Cached result' }])
    expect(onUpdate).toHaveBeenCalledOnce()
    controller.abort()
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
    expect(request!.signal.aborted).toBe(true)
    request!.onUpdate?.([{ id: 'late', title: 'Late update' }])
    finish([{ id: 'late', title: 'Late result' }])
    expect(onUpdate).toHaveBeenCalledOnce()

    request = undefined
    onUpdate.mockClear()
    const disabled = search.query([provider.id], { onUpdate })
    await vi.waitFor(() => expect(request).toBeDefined())
    runtime.updatePreferences(provider.id, { enabled: false })
    expect(request!.signal.aborted).toBe(true)
    expect(await disabled).toMatchObject([{ items: [], error: expect.stringContaining('disabled') }])
    expect(onUpdate).toHaveBeenCalledOnce()
    expect(onUpdate.mock.lastCall![0]).toMatchObject({ providerId: provider.id, items: [], error: expect.stringContaining('disabled') })
    request!.onUpdate?.([{ id: 'late', title: 'Late update' }])
    finish([{ id: 'late', title: 'Late result' }])
    expect(onUpdate).toHaveBeenCalledOnce()
  })

  it.each(['consumer', 'runtime'])('ignores pending provider updates after the %s is disposed', async disposed => {
    const search = await openFinder()
    let request: SearchRequest | undefined
    handlers.set(provider.id, value => { request = value; return new Promise(() => {}) })
    runtime.updatePreferences(provider.id, { enabled: true })
    const onUpdate = vi.fn()
    const pending = search.query([provider.id], { onUpdate })
    await vi.waitFor(() => expect(request).toBeDefined())
    if (disposed === 'consumer') runtime.updatePreferences(finder.id, { enabled: false })
    else runtime.dispose()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    request!.onUpdate?.([{ id: 'late', title: 'Late update' }])
    expect(onUpdate).not.toHaveBeenCalled()
  })

  it('notifies data and connection changes and releases subscriptions when the search consumer is disabled', async () => {
    const search = await openFinder()
    const changed = vi.fn()
    search.subscribe(changed)
    runtime.updatePreferences(provider.id, { enabled: true })
    expect(changed).toHaveBeenCalledOnce()
    await search.query([provider.id])
    contexts.get(provider.id)!.storage.write({ version: 1, items: ['new link'] })
    expect(changed).toHaveBeenCalledTimes(2)
    writeRecord('connection.work', { version: 1, id: 'work', sourceId: 'test.source', name: 'Work', config: {}, connected: false, revision: 1 })
    expect(changed).toHaveBeenCalledTimes(3)
    writeRecord('plugin.unrelated', { ignored: true })
    expect(changed).toHaveBeenCalledTimes(3)
    runtime.updatePreferences(finder.id, { enabled: false })
    runtime.updatePreferences(provider.id, { enabled: false })
    expect(changed).toHaveBeenCalledTimes(3)
  })

  it('rejects a search factory that disagrees with its declared metadata', async () => {
    const search = await openFinder()
    modules.importPackage.mockResolvedValue({ createPlugin: () => ({ panel: () => () => {} }) })
    runtime.updatePreferences(provider.id, { enabled: true })
    expect(await search.query([provider.id])).toMatchObject([{ items: [], error: expect.stringContaining('metadata') }])
    expect(runtime.issues[provider.id]).toContain('metadata')
  })

  it('guards registered focus handlers after their view has been disposed', async () => {
    await runtime.initialize()
    const focus = vi.fn()
    let viewContext: ViewContext | undefined
    modules.importPackage.mockResolvedValue({ createPlugin: () => ({ panel: (_element: HTMLElement, view: ViewContext) => {
      viewContext = view; view.setFocusHandler?.(focus)
      return () => {}
    } }) })
    runtime.updatePreferences(finder.id, { enabled: true })
    const publish = vi.fn<(handler: (() => void) | undefined) => void>()
    const controller = new AbortController()
    await runtime.mount(finder.id, 'panel', document.createElement('div'), controller.signal, undefined, undefined, publish)
    const handler = publish.mock.lastCall![0]!
    handler()
    expect(focus).toHaveBeenCalledOnce()
    controller.abort()
    expect(publish.mock.lastCall![0]).toBeUndefined()
    handler(); viewContext!.setFocusHandler?.(focus)
    expect(focus).toHaveBeenCalledOnce()
    expect(publish.mock.lastCall![0]).toBeUndefined()
  })
})
