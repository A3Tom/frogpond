import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseWorkspace, WORKSPACE_STORAGE_KEY } from '../src/composables/useWorkspace'
import { ConnectionBroker } from '../src/plugins/connections'
import { PREFIX, readRecord, subscribeRecords, writeRecord } from '../src/plugins/records'
import type { Connection, InstalledSource } from '../src/plugins/sdk'
import { applyConfigManifest, createConfigManifest, parseConfigManifest, summarizeConfigManifest } from '../src/services/configManifest'
import type { ConfigManifest } from '../src/services/configManifest'
import type { Workspace } from '../src/types'

class TestLocks {
  private tails = new Map<string, Promise<void>>()
  request<T>(name: string, _options: LockOptions, callback: () => T | Promise<T>): Promise<T> {
    const previous = this.tails.get(name) ?? Promise.resolve()
    let release!: () => void
    this.tails.set(name, new Promise<void>(resolve => { release = resolve }))
    return previous.then(callback).finally(() => release())
  }
}
const source: InstalledSource = {
  id: 'demo.source', kind: 'data-source', name: 'Demo', version: '1', apiVersion: 1, entry: 'index.js',
  path: 'addons/demo.source/', revision: 'build', capabilities: ['items'], fields: [],
}
const workspace = (): Workspace => ({
  version: 1, lists: [{ id: 'today', name: 'Today', tasks: [{ id: 'task', title: 'Keep this task', completed: false, createdAt: '2026-11-28T12:00:00Z' }] }],
  activeListId: 'today', settings: { name: 'Alex', clockFormat: '24', showSeconds: false, showGreeting: true, showQuote: true,
    showTodos: true, customizeIconOnly: false, locationIconOnly: false, todoIconOnly: false, frogpondIconOnly: false,
    todoPosition: 'right', clockPosition: 'center', overlay: 0.24 }, photoOffset: 2, photoDate: '2026-11-28',
})
const preferences = () => ({ version: 1, enabled: true, widget: true, hidden: false, panelSide: 'right', widgetSide: 'left',
  panelSize: 'regular', widgetSize: 'compact', connectionIds: ['connection-id'] })
const connection = (revision = 2): Connection => ({ version: 1, id: 'connection-id', sourceId: source.id, name: 'Engineering',
  config: { team: 'Engineering' }, connected: true, revision })
function manifest(): ConfigManifest {
  return { format: 'frogpond-config', version: 1, exportedAt: '2026-11-28T12:00:00Z', workspace: workspace(), addons: {} }
}
beforeEach(() => { localStorage.clear(); vi.stubGlobal('navigator', { locks: new TestLocks() }) })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('global configuration manifests', () => {
  it('round trips independent icon-only choices and accepts older manifests without them', async () => {
    const current = workspace()
    Object.assign(current.settings, { customizeIconOnly: true, locationIconOnly: false, todoIconOnly: true, frogpondIconOnly: true })
    const exported = parseConfigManifest(createConfigManifest(current))
    await applyConfigManifest(exported)
    expect(JSON.parse(localStorage.getItem(WORKSPACE_STORAGE_KEY)!).settings)
      .toMatchObject({ customizeIconOnly: true, locationIconOnly: false, todoIconOnly: true, frogpondIconOnly: true })
    const legacy = JSON.parse(JSON.stringify(manifest()))
    for (const key of ['customizeIconOnly', 'locationIconOnly', 'todoIconOnly', 'frogpondIconOnly']) delete legacy.workspace.settings[key]
    await applyConfigManifest(parseConfigManifest(JSON.stringify(legacy)))
    const restored = parseWorkspace(localStorage.getItem(WORKSPACE_STORAGE_KEY)!)!
    expect(restored.settings).toMatchObject({ customizeIconOnly: false, locationIconOnly: false, todoIconOnly: false, frogpondIconOnly: false })
    expect(restored.lists).toEqual(workspace().lists)
    expect(restored.settings.name).toBe('Alex')
  })

  it.each(['customizeIconOnly', 'locationIconOnly', 'todoIconOnly', 'frogpondIconOnly'])('rejects invalid %s values before importing any data', async key => {
    const original = JSON.stringify(workspace())
    localStorage.setItem(WORKSPACE_STORAGE_KEY, original)
    for (const value of ['true', 1, null]) {
      const incoming = manifest()
      Object.assign(incoming.workspace.settings, { [key]: value })
      expect(() => parseConfigManifest(JSON.stringify(incoming))).toThrow('workspace settings')
      await expect(applyConfigManifest(incoming)).rejects.toThrow('workspace settings')
      expect(localStorage.getItem(WORKSPACE_STORAGE_KEY)).toBe(original)
    }
  })

  it('round trips widget placement under the clock and rejects it for panel placement', async () => {
    const clockPreferences = { ...preferences(), widgetSide: 'clock' }
    writeRecord('preferences.demo.items', clockPreferences)
    const exported = parseConfigManifest(createConfigManifest(workspace()))
    await applyConfigManifest(exported)
    expect(readRecord('preferences.demo.items')).toEqual(clockPreferences)
    exported.addons['preferences.demo.items'] = { version: 1, value: { ...clockPreferences, panelSide: 'clock' } }
    expect(() => parseConfigManifest(JSON.stringify(exported))).toThrow()
  })

  it('round trips search shortcut preferences and provider exclusions, rejecting invalid shortcuts before import', async () => {
    const saved = { ...preferences(), hotkey: 'Mod+K' }
    writeRecord('preferences.fuzzy.finder', saved)
    writeRecord('plugin.fuzzy.finder', { version: 1, disabledProviderIds: ['curated.links'] })
    const exported = parseConfigManifest(createConfigManifest(workspace()))
    await applyConfigManifest(exported)
    expect(readRecord('preferences.fuzzy.finder')).toEqual(saved)
    expect(readRecord('plugin.fuzzy.finder')).toEqual({ version: 1, disabledProviderIds: ['curated.links'] })
    exported.addons['preferences.fuzzy.finder'] = { version: 1, value: { ...saved, hotkey: 'Ctrl+Unknown' } }
    await expect(applyConfigManifest(exported)).rejects.toThrow('preferences.fuzzy.finder')
    expect(readRecord('preferences.fuzzy.finder')).toEqual(saved)
  })

  it.each([undefined, 'all', 'selected'] as const)('round trips connection selection mode %s without changing connection IDs', async connectionMode => {
    const saved = { ...preferences(), ...(connectionMode ? { connectionMode } : {}) }
    writeRecord('preferences.repository.activity', saved)
    const exported = parseConfigManifest(createConfigManifest(workspace()))
    await applyConfigManifest(exported)
    expect(readRecord('preferences.repository.activity')).toEqual(saved)
  })

  it.each(['automatic', null, true])('rejects unsupported connection selection mode %s and retains saved records', async connectionMode => {
    const incoming = manifest()
    incoming.addons['preferences.repository.activity'] = { version: 1, value: { ...preferences(), connectionMode } }
    const original = JSON.stringify(workspace())
    localStorage.setItem(WORKSPACE_STORAGE_KEY, original)
    expect(() => parseConfigManifest(JSON.stringify(incoming))).toThrow('preferences.repository.activity')
    await expect(applyConfigManifest(incoming)).rejects.toThrow('preferences.repository.activity')
    expect(localStorage.getItem(WORKSPACE_STORAGE_KEY)).toBe(original)

    writeRecord('preferences.repository.activity', { ...preferences(), connectionMode })
    const retained = localStorage.getItem(PREFIX + 'preferences.repository.activity')
    expect(() => createConfigManifest(workspace())).toThrow('preferences.repository.activity')
    await expect(applyConfigManifest(manifest())).resolves.toBeUndefined()
    expect(localStorage.getItem(PREFIX + 'preferences.repository.activity')).toBe(retained)
    const replacement = manifest()
    replacement.addons['preferences.repository.activity'] = { version: 1, value: preferences() }
    await expect(applyConfigManifest(replacement)).rejects.toThrow('retained; import was cancelled')
    expect(localStorage.getItem(PREFIX + 'preferences.repository.activity')).toBe(retained)
  })

  it('exports live settings/tasks and all scoped plugin records while excluding credentials, caches, and unrelated data', () => {
    writeRecord('preferences.demo.items', { ...preferences(), hidden: true, enabled: false })
    writeRecord('plugin.demo.items', { version: 8, filter: 'open' })
    writeRecord('connection.connection-id', connection())
    writeRecord('credentials.connection-id', { token: 'keep-secret-out' })
    writeRecord('cache.connection-id.result', { response: 'private-result' })
    localStorage.setItem('unrelated', 'keep-unrelated-out')
    const exported = createConfigManifest(workspace())
    const parsed = parseConfigManifest(exported)
    expect(parsed.workspace).toEqual(workspace())
    expect(parsed.addons['preferences.demo.items']).toEqual({ version: 1, value: { ...preferences(), hidden: true, enabled: false } })
    expect(parsed.addons['plugin.demo.items']).toEqual({ version: 1, value: { version: 8, filter: 'open' } })
    expect(exported).not.toMatch(/keep-secret-out|private-result|keep-unrelated-out/)
    expect(summarizeConfigManifest(parsed, ['demo.items'])).toEqual({ pluginCount: 1, connectionCount: 1, listCount: 1,
      taskCount: 1, missingPackageIds: ['demo.source'] })
    expect(localStorage.getItem(WORKSPACE_STORAGE_KEY)).toBeNull()
  })

  it('validates the entire file before mutations, including host preferences, IDs, settings, and tasks', async () => {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(workspace()))
    for (const bad of [
      '{', JSON.stringify({ ...manifest(), version: 2 }),
      JSON.stringify({ ...manifest(), addons: { 'credentials.connection-id': { version: 1, value: {} } } }),
      JSON.stringify({ ...manifest(), addons: { 'preferences.demo.items': { version: 1, value: { ...preferences(), hidden: 'yes' } } } }),
      JSON.stringify({ ...manifest(), addons: { 'connection.wrong-id': { version: 1, value: connection() } } }),
      JSON.stringify({ ...manifest(), workspace: { ...workspace(), settings: { ...workspace().settings, clockFormat: 12 } } }),
      JSON.stringify({ ...manifest(), addons: { 'preferences.demo.items': { version: 1, value: { ...preferences(), panelSide: ['left'] } } } }),
      JSON.stringify({ ...manifest(), workspace: { ...workspace(), lists: [{ id: 'today', name: 'Today', tasks: [null] }] } }),
    ]) expect(() => parseConfigManifest(bad)).toThrow()
    const tampered = manifest()
    tampered.workspace.lists[0]!.tasks[0]!.title = ''
    await expect(applyConfigManifest(tampered)).rejects.toThrow()
    expect(localStorage.getItem(WORKSPACE_STORAGE_KEY)).toBe(JSON.stringify(workspace()))
  })

  it('replaces recognised configuration, retains unrelated/unsupported data, preserves connection IDs and drops secrets/cache', async () => {
    writeRecord('preferences.old.plugin', preferences())
    writeRecord('plugin.old.plugin', { data: 'old' })
    writeRecord('connection.connection-id', connection(9))
    writeRecord('credentials.connection-id', { token: 'old-secret' })
    writeRecord('cache.connection-id.old', { private: 'result' })
    localStorage.setItem(PREFIX + 'preferences.future.plugin', '{"version":5,"value":{"future":true}}')
    localStorage.setItem('another-app', 'unchanged')
    const incoming = manifest()
    incoming.addons['preferences.demo.items'] = { version: 1, value: preferences() }
    incoming.addons['plugin.demo.items'] = { version: 1, value: { version: 3, items: ['retained'] } }
    incoming.addons['connection.connection-id'] = { version: 1, value: { ...connection() } }
    const notifications = vi.fn()
    const unsubscribe = subscribeRecords(notifications)
    const workspaceChanged = vi.fn()
    window.addEventListener('storage', workspaceChanged)
    try {
      await applyConfigManifest(incoming)
      expect(readRecord('connection.connection-id')).toMatchObject({ ...connection(10), connected: false })
      expect(readRecord('preferences.demo.items')).toEqual(preferences())
      expect(readRecord('plugin.demo.items')).toEqual({ version: 3, items: ['retained'] })
      expect(localStorage.getItem(PREFIX + 'preferences.old.plugin')).toBeNull()
      expect(localStorage.getItem(PREFIX + 'plugin.old.plugin')).toBeNull()
      expect(localStorage.getItem(PREFIX + 'credentials.connection-id')).toBeNull()
      expect(localStorage.getItem(PREFIX + 'cache.connection-id.old')).toBeNull()
      expect(localStorage.getItem(PREFIX + 'preferences.future.plugin')).toBe('{"version":5,"value":{"future":true}}')
      expect(localStorage.getItem('another-app')).toBe('unchanged')
      expect(localStorage.getItem(WORKSPACE_STORAGE_KEY)).toBe(JSON.stringify(incoming.workspace))
      expect(notifications).toHaveBeenCalledWith(null)
      expect(workspaceChanged).toHaveBeenCalledWith(expect.objectContaining({ key: WORKSPACE_STORAGE_KEY }))
    } finally { unsubscribe(); window.removeEventListener('storage', workspaceChanged) }
  })

  it('round trips future plugin/host envelopes without rewriting them and blocks conflicts with unknown local formats', async () => {
    const future = { version: 8, value: { arbitrary: ['future'] }, extra: 'keep' }
    localStorage.setItem(PREFIX + 'plugin.future.plugin', JSON.stringify(future))
    const exported = parseConfigManifest(createConfigManifest(workspace()))
    expect(exported.addons['plugin.future.plugin']).toEqual(future)
    await applyConfigManifest(exported)
    expect(localStorage.getItem(PREFIX + 'plugin.future.plugin')).toBe(JSON.stringify(future))
    exported.addons['plugin.future.plugin'] = { version: 1, value: { replacement: true } }
    await expect(applyConfigManifest(exported)).rejects.toThrow(/retained; import was cancelled/)
    expect(localStorage.getItem(PREFIX + 'plugin.future.plugin')).toBe(JSON.stringify(future))
  })

  it('retains opaque future connections and their associated local records without mutating compatible-looking values', async () => {
    const future = { version: 2, value: { ...connection() }, extra: 'keep' }
    const raw = JSON.stringify(future, null, 2)
    localStorage.setItem(PREFIX + 'connection.connection-id', raw)
    writeRecord('credentials.connection-id', { token: 'retain-private-local-value' })
    writeRecord('cache.connection-id.old', { private: 'retained' })
    const incoming = parseConfigManifest(createConfigManifest(workspace()))
    await applyConfigManifest(incoming)
    expect(localStorage.getItem(PREFIX + 'connection.connection-id')).toBe(raw)
    expect(readRecord('credentials.connection-id')).toEqual({ token: 'retain-private-local-value' })
    expect(readRecord('cache.connection-id.old')).toEqual({ private: 'retained' })
    localStorage.removeItem(PREFIX + 'connection.connection-id')
    await applyConfigManifest(incoming)
    expect(localStorage.getItem(PREFIX + 'connection.connection-id')).toBe(JSON.stringify(future))
  })

  it('preserves unsupported saved workspace data by refusing fallback exports and replacement imports', async () => {
    const unknown = '{"version":9,"futureSettings":true}'
    localStorage.setItem(WORKSPACE_STORAGE_KEY, unknown)
    expect(() => createConfigManifest(workspace())).toThrow(/unsupported workspace/)
    await expect(applyConfigManifest(manifest())).rejects.toThrow(/unsupported workspace/)
    expect(localStorage.getItem(WORKSPACE_STORAGE_KEY)).toBe(unknown)
  })

  it('restores every changed key if a browser storage write fails', async () => {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(workspace()))
    writeRecord('preferences.old.plugin', preferences())
    writeRecord('connection.connection-id', connection())
    writeRecord('credentials.connection-id', { token: 'old-secret' })
    const before = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)!).map(key => [key, localStorage.getItem(key)])
    const setItem = Storage.prototype.setItem
    const notifications = vi.fn()
    const unsubscribe = subscribeRecords(notifications)
    let failOnce = true
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === WORKSPACE_STORAGE_KEY && failOnce) { failOnce = false; throw new Error('Quota exceeded') }
      setItem.call(this, key, value)
    })
    try {
      await expect(applyConfigManifest(manifest())).rejects.toThrow(/previous configuration was restored/)
      expect(Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)!).map(key => [key, localStorage.getItem(key)])).toEqual(before)
      expect(notifications).not.toHaveBeenCalled()
    } finally { unsubscribe() }
  })

  it('cancels an import waiting for a connection lock before changing any data', async () => {
    const lockManager = navigator.locks
    const controller = new AbortController()
    const incoming = manifest()
    incoming.addons['connection.connection-id'] = { version: 1, value: { ...connection() } }
    let release!: () => void
    const blocker = lockManager.request('frogpond.addons.connection.connection-id', { mode: 'exclusive' }, () => new Promise<void>(resolve => { release = resolve }))
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    const applying = applyConfigManifest(incoming, controller.signal)
    const rejected = expect(applying).rejects.toMatchObject({ name: 'AbortError' })
    controller.abort()
    release()
    await blocker
    await rejected
    expect(localStorage.length).toBe(0)
  })

  it('invalidates late connection setup and responses so they cannot restore pre-import credentials or caches', async () => {
    let finishSetup!: () => void
    const setup = new Promise<void>(resolve => { finishSetup = resolve })
    let delaySetup = false
    let finishQuery!: (value: { old: boolean }) => void
    const response = new Promise<{ old: boolean }>(resolve => { finishQuery = resolve })
    const broker = new ConnectionBroker(() => [source], async () => ({ connect: () => delaySetup ? setup : Promise.resolve(), query: () => response }))
    try {
      const id = await broker.create(source.id, 'Engineering', {})
      const reading = broker.query(id, 'items', {})
      delaySetup = true
      const connecting = broker.reconnect(id)
      const rejected = expect(connecting).rejects.toThrow()
      await vi.waitFor(() => expect(broker.get(id)?.revision).toBe(2))
      const incoming = manifest()
      incoming.addons[`connection.${id}`] = { version: 1, value: { ...connection(), id } }
      await applyConfigManifest(incoming)
      finishSetup()
      finishQuery({ old: true })
      await rejected
      expect(await reading).toMatchObject({ status: 'error' })
      expect(broker.get(id)).toMatchObject({ id, revision: 3, connected: false })
      expect(localStorage.getItem(PREFIX + `credentials.${id}`)).toBeNull()
      expect(Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter(key => key?.startsWith(PREFIX + `cache.${id}.`))).toEqual([])
    } finally { broker.dispose() }
  })
})
