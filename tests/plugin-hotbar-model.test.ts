import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getHotbarPlugins, getPluginHotkeys, reorderHotbar } from '../src/plugins/hotbar'
import { PREFIX, readRecord, writeRecord } from '../src/plugins/records'
import type { InstalledPlugin, PluginPreferences } from '../src/plugins/sdk'
import { applyConfigManifest, createConfigManifest, parseConfigManifest } from '../src/services/configManifest'
import type { Workspace } from '../src/types'

const modules = vi.hoisted(() => ({ loadCatalog: vi.fn(), importPackage: vi.fn() }))
vi.mock('../src/plugins/catalog', () => ({ ...modules, loadSource: vi.fn(), packageUrl: () => '' }))
import { createPluginRuntime } from '../src/plugins/runtime'

const plugins: InstalledPlugin[] = Array.from({ length: 12 }, (_, index) => ({
  id: `test.plugin${index}`, name: `Plugin ${index}`, kind: 'plugin', apiVersion: 1, version: '1',
  entry: 'index.js', path: `addons/test.plugin${index}/`, revision: 'build',
  views: { panel: { sizes: ['regular'], positions: ['right'] } },
}))
const defaults: PluginPreferences = {
  version: 1, enabled: true, widget: false, connectionIds: ['keep-connection'],
  panelSide: 'right', panelSize: 'regular', widgetSide: 'left', widgetSize: 'compact',
}
function preferences(patches: Record<string, Partial<PluginPreferences>> = {}): Record<string, PluginPreferences> {
  return Object.fromEntries(plugins.map(plugin => [plugin.id, { ...defaults, ...patches[plugin.id] }]))
}
const workspace: Workspace = {
  version: 1, lists: [{ id: 'today', name: 'Today', tasks: [] }], activeListId: 'today',
  settings: { name: '', clockFormat: '24', showSeconds: false, showGreeting: true, showQuote: true,
    showTodos: true, customizeIconOnly: false, locationIconOnly: false, todoIconOnly: false, frogpondIconOnly: false,
    todoPosition: 'right', clockPosition: 'center', overlay: 0.24 },
  photoOffset: 0, photoDate: '2026-12-02',
}
let runtime: ReturnType<typeof createPluginRuntime> | undefined
beforeEach(() => {
  localStorage.clear()
  modules.loadCatalog.mockResolvedValue({ version: 1, packages: plugins })
})
afterEach(() => { runtime?.dispose(); runtime = undefined })

describe('hotbar ordering and shortcuts', () => {
  it('keeps existing catalog order and assigns only the first ten digit shortcuts', () => {
    const saved = preferences()
    expect(getHotbarPlugins(plugins, saved)).toEqual(plugins)
    const shortcuts = getPluginHotkeys(plugins, saved)
    expect(plugins.slice(0, 10).map(plugin => shortcuts[plugin.id])).toEqual('1234567890'.split(''))
    expect(shortcuts[plugins[10]!.id]).toBeUndefined()
    expect(shortcuts[plugins[11]!.id]).toBeUndefined()
    expect(saved[plugins[0]!.id]?.hotkey).toBeUndefined()
  })

  it('filters unavailable panels and sorts saved positions stably without changing catalog data', () => {
    const saved = preferences({
      'test.plugin0': { enabled: false }, 'test.plugin1': { hidden: true },
      'test.plugin2': { showInHotbar: false }, 'test.plugin4': { hotbarPosition: 1 },
      'test.plugin5': { hotbarPosition: 0 }, 'test.plugin6': { hotbarPosition: 1 },
    })
    const widgets = { ...plugins[3]!, views: { widget: { sizes: ['compact' as const], positions: ['left' as const] } } }
    const catalog = [...plugins.slice(0, 3), widgets, ...plugins.slice(4)]
    expect(getHotbarPlugins(catalog, saved).map(plugin => plugin.id))
      .toEqual(['test.plugin5', 'test.plugin4', 'test.plugin6', ...plugins.slice(7).map(plugin => plugin.id)])
    expect(catalog[0]!.id).toBe('test.plugin0')
    expect(getPluginHotkeys(catalog, saved)['test.plugin5']).toBe('1')
  })

  it('moves items in both directions and keeps custom shortcuts attached to their plugin', () => {
    const ids = plugins.slice(0, 3).map(plugin => plugin.id)
    expect(reorderHotbar(ids, ids[0]!, ids[2]!)).toEqual([ids[1], ids[2], ids[0]])
    expect(reorderHotbar(ids, ids[2]!, ids[0]!)).toEqual([ids[2], ids[0], ids[1]])
    expect(reorderHotbar(ids, 'missing', ids[0]!)).toEqual(ids)
    const saved = preferences({ 'test.plugin0': { hotkey: 'Mod+K' } })
    reorderHotbar(ids, ids[2]!, ids[0]!).forEach((id, index) => { saved[id]!.hotbarPosition = index })
    const shortcuts = getPluginHotkeys(plugins, saved)
    expect(shortcuts['test.plugin2']).toBe('1')
    expect(shortcuts['test.plugin0']).toBe('Mod+K')
    expect(shortcuts['test.plugin1']).toBe('3')
    expect(ids).toEqual(plugins.slice(0, 3).map(plugin => plugin.id))
  })

  it('reserves explicit bindings before automatic digits, including offbar bindings and explicit off', () => {
    const saved = preferences({
      'test.plugin0': { hotkey: '' }, 'test.plugin1': { hotkey: 'Mod+K' },
      'test.plugin2': { hotkey: 'Ctrl+K' }, 'test.plugin10': { hotkey: '4', showInHotbar: false },
      'test.plugin11': { hotkey: '5', enabled: false },
    })
    const shortcuts = getPluginHotkeys(plugins, saved)
    expect(shortcuts['test.plugin0']).toBeUndefined()
    expect(shortcuts['test.plugin1']).toBe('Mod+K')
    expect(shortcuts['test.plugin2']).toBeUndefined()
    expect(shortcuts['test.plugin3']).toBeUndefined()
    expect(shortcuts['test.plugin4']).toBe('5')
    expect(shortcuts['test.plugin10']).toBe('4')
    expect(shortcuts['test.plugin11']).toBeUndefined()
  })
})

describe('saved hotbar preferences', () => {
  it('edits hotbar fields and resets a shortcut without changing plugin data or connections', async () => {
    writeRecord('preferences.test.plugin0', { ...defaults, hotkey: 'Mod+K', extraPreference: 'keep' })
    writeRecord('plugin.test.plugin0', { version: 8, data: ['keep'] })
    runtime = createPluginRuntime()
    await runtime.initialize()
    runtime.updatePreferences('test.plugin0', { showInHotbar: false, hotbarPosition: 3, hotkey: undefined })
    expect(readRecord('preferences.test.plugin0')).toMatchObject({
      showInHotbar: false, hotbarPosition: 3, connectionIds: ['keep-connection'], extraPreference: 'keep',
    })
    expect(readRecord<Record<string, unknown>>('preferences.test.plugin0')).not.toHaveProperty('hotkey')
    expect(readRecord('plugin.test.plugin0')).toEqual({ version: 8, data: ['keep'] })
    expect(runtime.preferences['test.plugin0']?.enabled).toBe(true)
  })

  it.each([{ showInHotbar: 'yes' }, { hotbarPosition: -1 }, { hotbarPosition: 1.5 }, { hotbarPosition: null }])(
    'retains incompatible saved hotbar data and blocks edits (%j)', async patch => {
      writeRecord('preferences.test.plugin0', { ...defaults, ...patch })
      const original = localStorage.getItem(PREFIX + 'preferences.test.plugin0')
      runtime = createPluginRuntime()
      await runtime.initialize()
      expect(runtime.preferences['test.plugin0']?.enabled).toBe(false)
      expect(runtime.issues['test.plugin0']).toContain('retained')
      runtime.updatePreferences('test.plugin0', { enabled: true })
      expect(localStorage.getItem(PREFIX + 'preferences.test.plugin0')).toBe(original)
    },
  )

  it('validates new fields before saving a patch and observes edits made in another tab', async () => {
    writeRecord('preferences.test.plugin0', defaults)
    runtime = createPluginRuntime()
    await runtime.initialize()
    runtime.updatePreferences('test.plugin0', { hotbarPosition: -1 })
    expect(readRecord('preferences.test.plugin0')).toEqual(defaults)
    expect(runtime.issues['test.plugin0']).toContain('valid hotbar')
    runtime.updatePreferences('test.plugin0', { hotbarPosition: 0 })
    expect(runtime.issues['test.plugin0']).toBeUndefined()
    localStorage.setItem(PREFIX + 'preferences.test.plugin0', JSON.stringify({
      version: 1, value: { ...defaults, showInHotbar: false, hotbarPosition: 2 },
    }))
    window.dispatchEvent(new StorageEvent('storage', { key: PREFIX + 'preferences.test.plugin0' }))
    expect(runtime.preferences['test.plugin0']).toMatchObject({ showInHotbar: false, hotbarPosition: 2 })
    runtime.updatePreferences('test.plugin0', { panelSide: 'right' })
    expect(readRecord('preferences.test.plugin0')).toMatchObject({ showInHotbar: false, hotbarPosition: 2 })
  })

  it('round trips hotbar settings through configuration backup and rejects malformed positions', async () => {
    const saved = { ...defaults, showInHotbar: false, hotbarPosition: 5, hotkey: '1' }
    writeRecord('preferences.test.plugin0', saved)
    const exported = parseConfigManifest(createConfigManifest(workspace))
    await applyConfigManifest(exported)
    expect(readRecord('preferences.test.plugin0')).toEqual(saved)
    exported.addons['preferences.test.plugin0'] = { version: 1, value: { ...saved, hotbarPosition: -1 } }
    await expect(applyConfigManifest(exported)).rejects.toThrow('preferences.test.plugin0')
    expect(readRecord('preferences.test.plugin0')).toEqual(saved)
  })
})
