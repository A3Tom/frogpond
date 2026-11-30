import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InstalledPlugin, InstalledSource, PluginContext } from '../src/plugins/sdk'

const modules = vi.hoisted(() => ({ loadCatalog: vi.fn(), importPackage: vi.fn(), loadSource: vi.fn() }))
vi.mock('../src/plugins/catalog', () => ({ ...modules, packageUrl: () => 'http://localhost/plugin.css' }))
import { createPluginRuntime } from '../src/plugins/runtime'
import { PREFIX, readRecord, writeRecord } from '../src/plugins/records'

const source: InstalledSource = {
  id: 'github.repositories', name: 'GitHub', kind: 'data-source', apiVersion: 1, version: '1',
  path: 'addons/github.repositories/', entry: 'index.js', revision: 'source', fields: [],
  capabilities: ['repository-activity', 'pipelines'],
}
const repositories: InstalledPlugin = {
  id: 'repository.activity', name: 'Repositories', kind: 'plugin', apiVersion: 1, version: '1',
  path: 'addons/repository.activity/', entry: 'index.js', revision: 'plugin', defaultConnections: 'all',
  views: { panel: { sizes: ['regular'], positions: ['right'] } },
  requires: [{ sourceId: source.id, capability: 'repository-activity' }],
}
const pipelines: InstalledPlugin = {
  ...repositories, id: 'pipeline.activity', name: 'Pipelines',
  requires: [{ sourceId: source.id, capability: 'pipelines' }],
}
const contexts = new Map<string, PluginContext>()
let runtime: ReturnType<typeof createPluginRuntime>
const query = vi.fn(async ({ capability }: { capability: string }) => ({ capability }))

function connection(id: string, sourceId = source.id, connected = true) {
  writeRecord(`connection.${id}`, { version: 1, id, sourceId, name: id, revision: 1, config: {}, connected })
}
function legacyPreferences(plugin: InstalledPlugin, connectionIds: string[]) {
  writeRecord(`preferences.${plugin.id}`, {
    version: 1, enabled: true, widget: false, panelSide: 'right', widgetSide: 'left',
    panelSize: 'regular', widgetSize: 'compact', connectionIds,
  })
}
async function open(plugin: InstalledPlugin) {
  runtime.updatePreferences(plugin.id, { enabled: true })
  await runtime.mount(plugin.id, 'panel', document.createElement('div'), new AbortController().signal)
  return contexts.get(plugin.id)!
}

beforeEach(() => {
  localStorage.clear(); contexts.clear(); query.mockClear()
  vi.stubGlobal('navigator', { locks: { request: async (_name: string, _options: LockOptions, callback: () => unknown) => callback() } })
  modules.loadCatalog.mockResolvedValue({ version: 1, packages: [source, repositories, pipelines] })
  modules.loadSource.mockResolvedValue({ connect: async () => {}, query })
  modules.importPackage.mockImplementation(async () => ({ createPlugin: (context: PluginContext) => {
    contexts.set(context.id, context)
    return { panel: () => () => {} }
  } }))
  runtime = createPluginRuntime()
})
afterEach(() => { runtime.dispose(); vi.unstubAllGlobals() })

describe('plugin connection defaults', () => {
  it('makes an existing GitHub connection usable in both drawers, including older empty bindings', async () => {
    connection('github')
    legacyPreferences(repositories, [])
    const original = localStorage.getItem(PREFIX + `preferences.${repositories.id}`)
    await runtime.initialize()
    expect(localStorage.getItem(PREFIX + `preferences.${repositories.id}`)).toBe(original)
    expect(query).not.toHaveBeenCalled()
    for (const plugin of [repositories, pipelines]) {
      const context = await open(plugin)
      expect(context.connections.list()).toEqual([{ id: 'github', sourceId: source.id, name: 'github', revision: 1, status: 'connected' }])
      const capability = plugin.requires![0]!.capability
      expect(await context.query('github', capability, {})).toMatchObject({ status: 'fresh', data: { capability } })
    }
    expect(query).toHaveBeenCalledTimes(2)
  })

  it('notifies mounted consumers about newly configured connections and disconnections', async () => {
    await runtime.initialize()
    const context = await open(repositories)
    const snapshots: string[][] = []
    const unsubscribe = context.connections.subscribe(() => snapshots.push(context.connections.list().map(item => `${item.id}:${item.status}`)))
    expect(context.connections.list()).toEqual([])
    connection('added')
    connection('added', source.id, false)
    expect(snapshots).toEqual([['added:connected'], ['added:disconnected']])
    expect(await context.query('added', 'repository-activity', {})).toMatchObject({ status: 'error', error: 'This connection is disconnected.' })
    expect(query).not.toHaveBeenCalled()
    unsubscribe()
  })

  it('retains older explicit selections and allows explicitly selecting none across reloads', async () => {
    connection('work'); connection('personal')
    legacyPreferences(repositories, ['work'])
    await runtime.initialize()
    let context = await open(repositories)
    expect(context.connections.list().map(item => item.id)).toEqual(['work'])
    expect(await context.query('personal', 'repository-activity', {})).toMatchObject({ status: 'error', error: 'Select a compatible connection in Customize.' })
    runtime.updatePreferences(repositories.id, { connectionIds: [] })
    expect(context.connections.list()).toEqual([])
    expect(readRecord(`preferences.${repositories.id}`)).toMatchObject({ connectionMode: 'selected', connectionIds: [] })
    runtime.dispose(); runtime = createPluginRuntime(); await runtime.initialize()
    context = await open(repositories)
    expect(context.connections.list()).toEqual([])
    runtime.updatePreferences(repositories.id, { connectionMode: 'all' })
    expect(context.connections.list().map(item => item.id)).toEqual(['work', 'personal'])
    expect(query).not.toHaveBeenCalled()
  })

  it('keeps an empty manual selection when its final legacy connection is deleted', async () => {
    connection('work'); connection('personal')
    legacyPreferences(repositories, ['work'])
    await runtime.initialize()
    const context = await open(repositories)
    expect(context.connections.list().map(item => item.id)).toEqual(['work'])
    await runtime.broker.remove('work')
    expect(context.connections.list()).toEqual([])
    expect(readRecord(`preferences.${repositories.id}`)).toMatchObject({ connectionMode: 'selected', connectionIds: [] })
    expect(runtime.broker.safeList().map(item => item.id)).toEqual(['personal'])
  })

  it('excludes incompatible connections and undeclared capabilities while keeping other plugins opt-in', async () => {
    connection('github'); connection('other', 'unrelated.source')
    modules.loadCatalog.mockResolvedValue({ version: 1, packages: [
      source, repositories,
      { ...pipelines, requires: [{ sourceId: source.id, capability: 'unsupported' }] },
      { ...repositories, id: 'manual.plugin', defaultConnections: undefined },
    ] })
    await runtime.initialize()
    const context = await open(repositories)
    expect(context.connections.list().map(item => item.id)).toEqual(['github'])
    expect(await context.query('other', 'repository-activity', {})).toMatchObject({ status: 'error' })
    expect(await context.query('github', 'pipelines', {})).toMatchObject({ status: 'error' })
    expect((await open(pipelines)).connections.list()).toEqual([])
    expect((await open({ ...repositories, id: 'manual.plugin' })).connections.list()).toEqual([])
    expect(query).not.toHaveBeenCalled()
  })

  it('retains unsupported saved selection modes instead of replacing them', async () => {
    legacyPreferences(repositories, ['github'])
    const saved = readRecord<Record<string, unknown>>(`preferences.${repositories.id}`)!
    writeRecord(`preferences.${repositories.id}`, { ...saved, connectionMode: 'future' })
    const original = localStorage.getItem(PREFIX + `preferences.${repositories.id}`)
    await runtime.initialize()
    expect(runtime.issues[repositories.id]).toContain('retained')
    runtime.updatePreferences(repositories.id, { enabled: true })
    expect(localStorage.getItem(PREFIX + `preferences.${repositories.id}`)).toBe(original)
    expect(runtime.preferences[repositories.id]?.enabled).toBe(false)
  })
})
