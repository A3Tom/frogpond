import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PluginManager from '../src/components/PluginManager.vue'
import { ConnectionBroker } from '../src/plugins/connections'
import { writeRecord } from '../src/plugins/records'
import type { InstalledPlugin, InstalledSource, PluginPreferences } from '../src/plugins/sdk'

const source: InstalledSource = {
  id: 'github.repositories', kind: 'data-source', name: 'GitHub', version: '1', apiVersion: 1,
  entry: 'index.js', path: 'addons/github.repositories/', revision: 'build', capabilities: ['repository-activity', 'pipelines'], fields: [],
}
const plugin: InstalledPlugin = {
  id: 'pipeline.activity', name: 'Pipelines', kind: 'plugin', version: '1', apiVersion: 1,
  entry: 'index.js', path: 'addons/pipeline.activity/', revision: 'build', defaultConnections: 'all',
  views: { panel: { sizes: ['regular'], positions: ['right'] } },
  requires: [{ sourceId: source.id, capability: 'pipelines' }],
}
const defaults: PluginPreferences = {
  version: 1, enabled: true, widget: false, panelSide: 'right', widgetSide: 'right',
  panelSize: 'regular', widgetSize: 'compact', connectionIds: [],
}
let wrapper: VueWrapper | undefined
let broker: ConnectionBroker | undefined

function connection(id: string, name = id, sourceId = source.id, connected = true) {
  writeRecord(`connection.${id}`, { version: 1, id, sourceId, name, config: {}, revision: 1, connected })
}
function manager(saved: Partial<PluginPreferences> = {}, metadata = plugin, sources = [source]) {
  const preferences = reactive<Record<string, PluginPreferences>>({ [metadata.id]: { ...defaults, ...saved } })
  broker = new ConnectionBroker(() => sources, async () => ({ connect: async () => {}, query: async () => null }))
  const update = vi.fn((id: string, patch: Partial<PluginPreferences>) => { preferences[id] = { ...preferences[id]!, ...patch } })
  wrapper = mount(PluginManager, { props: { plugins: [metadata], preferences, issues: {}, sources, broker, onUpdate: update } })
  return { preferences, update, wrapper }
}

beforeEach(() => { localStorage.clear() })
afterEach(() => { wrapper?.unmount(); wrapper = undefined; broker?.dispose(); broker = undefined })

describe('plugin connection selection', () => {
  it('uses configured compatible connections by default and excludes unrelated or unsupported sources', async () => {
    connection('work', 'Work GitHub')
    connection('local', 'Local files', 'local.repositories')
    connection('old', 'Old source', 'old.github')
    const state = manager()
    await flushPromises()
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use all compatible connections for Pipelines"]').element.checked).toBe(true)
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use Work GitHub for Pipelines"]').element.checked).toBe(true)
    expect(state.wrapper.text()).not.toContain('Local files')
    expect(state.wrapper.text()).not.toContain('Old source')
    expect(state.wrapper.text()).not.toContain('Choose one or more connections.')
    expect(state.update).not.toHaveBeenCalled()
    await state.wrapper.setProps({ sources: [{ ...source, capabilities: ['repository-activity'] }] })
    expect(state.wrapper.find('[aria-label="Use Work GitHub for Pipelines"]').exists()).toBe(false)
    expect(state.wrapper.text()).toContain('Add a compatible connection')
  })

  it('retains existing specific selections and the old default for plugins without automatic selection', async () => {
    connection('personal', 'Personal GitHub')
    connection('work', 'Work GitHub')
    const state = manager({ connectionIds: ['work'] })
    await flushPromises()
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use all compatible connections for Pipelines"]').element.checked).toBe(false)
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use Work GitHub for Pipelines"]').element.checked).toBe(true)
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use Personal GitHub for Pipelines"]').element.checked).toBe(false)
    state.preferences[plugin.id] = { ...defaults }
    await state.wrapper.setProps({ plugins: [{ ...plugin, defaultConnections: undefined }] })
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use Work GitHub for Pipelines"]').element.checked).toBe(false)
    expect(state.wrapper.text()).toContain('Choose one or more connections.')
  })

  it('automatically includes later connections and keeps an explicit empty selection empty', async () => {
    const state = manager()
    await flushPromises()
    connection('work', 'Work GitHub')
    await flushPromises()
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use Work GitHub for Pipelines"]').element.checked).toBe(true)
    await state.wrapper.get('[aria-label="Use Work GitHub for Pipelines"]').setValue(false)
    expect(state.preferences[plugin.id]).toMatchObject({ connectionMode: 'selected', connectionIds: [] })
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use all compatible connections for Pipelines"]').element.checked).toBe(false)
    connection('personal', 'Personal GitHub')
    await flushPromises()
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use Work GitHub for Pipelines"]').element.checked).toBe(false)
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use Personal GitHub for Pipelines"]').element.checked).toBe(false)
  })

  it('allows all connections to be restored while retaining saved specific IDs and snapshots all on opt-out', async () => {
    connection('personal', 'Personal GitHub')
    connection('work', 'Work GitHub')
    const state = manager({ connectionIds: ['work'], connectionMode: 'selected' })
    await flushPromises()
    const all = state.wrapper.get('[aria-label="Use all compatible connections for Pipelines"]')
    await all.setValue(true)
    expect(state.update).toHaveBeenLastCalledWith(plugin.id, { connectionMode: 'all' })
    expect(state.preferences[plugin.id]).toMatchObject({ connectionMode: 'all', connectionIds: ['work'] })
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use Personal GitHub for Pipelines"]').element.checked).toBe(true)
    await all.setValue(false)
    expect(state.preferences[plugin.id]).toMatchObject({ connectionMode: 'selected', connectionIds: ['personal', 'work'] })
    await state.wrapper.get('[aria-label="Use Personal GitHub for Pipelines"]').setValue(false)
    expect(state.preferences[plugin.id]?.connectionIds).toEqual(['work'])
  })

  it('keeps disconnected selections visible and lets unavailable explicit bindings be removed', async () => {
    connection('work', 'Work GitHub', source.id, false)
    connection('missing', 'Unavailable GitHub', 'missing.github')
    const state = manager({ connectionIds: ['work', 'missing'], connectionMode: 'selected' })
    await flushPromises()
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use Work GitHub for Pipelines"]').element.checked).toBe(true)
    expect(state.wrapper.text()).toContain('disconnected')
    expect(state.wrapper.get<HTMLInputElement>('[aria-label="Use Unavailable GitHub for Pipelines"]').element.checked).toBe(true)
    expect(state.wrapper.text()).toContain('Unavailable — deselect to remove this binding')
    await state.wrapper.get('[aria-label="Use Unavailable GitHub for Pipelines"]').setValue(false)
    expect(state.preferences[plugin.id]).toMatchObject({ connectionMode: 'selected', connectionIds: ['work'] })
    expect(state.wrapper.find('[aria-label="Use Unavailable GitHub for Pipelines"]').exists()).toBe(false)
  })
})
