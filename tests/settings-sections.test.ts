import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, onBeforeUnmount, onMounted, reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsPanel from '../src/components/SettingsPanel.vue'
import SettingsSection from '../src/components/SettingsSection.vue'
import PluginManager from '../src/components/PluginManager.vue'
import { ConnectionBroker } from '../src/plugins/connections'
import type { InstalledPlugin, PluginPreferences } from '../src/plugins/sdk'
import type { Settings } from '../src/types'

const settings: Settings = {
  name: '', clockFormat: '24', showSeconds: false, showGreeting: true,
  showQuote: true, showTodos: true, customizeIconOnly: false,
  locationIconOnly: false, todoIconOnly: false, frogpondIconOnly: false,
  todoPosition: 'right', clockPosition: 'center', overlay: 0.2,
}
const plugin: InstalledPlugin = {
  id: 'test.links', name: 'Links', kind: 'plugin', apiVersion: 1, version: '1.0',
  entry: 'index.js', path: 'addons/test.links/', revision: 'build',
  views: {
    panel: { sizes: ['regular', 'wide'], positions: ['left', 'right'] },
    widget: { sizes: ['compact'], positions: ['right'] },
    settings: true,
  },
}
const notes: InstalledPlugin = { ...plugin, id: 'test.notes', name: 'Notes', path: 'addons/test.notes/' }
const defaults: PluginPreferences = {
  version: 1, enabled: false, widget: false, panelSide: 'right', widgetSide: 'right',
  panelSize: 'regular', widgetSize: 'compact', connectionIds: [],
}
let wrapper: VueWrapper | undefined
let broker: ConnectionBroker | undefined

function manager(saved: Record<string, Partial<PluginPreferences>> = {}, issues: Record<string, string> = {}) {
  const preferences = reactive<Record<string, PluginPreferences>>(Object.fromEntries(
    [plugin.id, notes.id, ...Object.keys(saved)].map(id => [id, { ...defaults, ...saved[id] }]),
  ))
  broker = new ConnectionBroker(() => [], async () => ({ connect: async () => {}, query: async () => null }))
  const update = vi.fn((id: string, patch: Partial<PluginPreferences>) => {
    preferences[id] = { ...preferences[id]!, ...patch }
  })
  wrapper = mount(PluginManager, {
    attachTo: document.body,
    props: { plugins: [plugin, notes], preferences, issues, sources: [], broker, onUpdate: update },
  })
  return { preferences, update, wrapper }
}

beforeEach(() => { localStorage.clear() })
afterEach(() => {
  wrapper?.unmount(); wrapper = undefined
  broker?.dispose(); broker = undefined
  document.body.replaceChildren()
})

describe('collapsible customization sections', () => {
  it('opens app and plugin settings independently and preserves mounted content when collapsed', async () => {
    const mounted = vi.fn()
    const disposed = vi.fn()
    const draft = defineComponent({
      setup() {
        onMounted(mounted)
        onBeforeUnmount(disposed)
        return () => h('input', { 'aria-label': 'Plugin draft' })
      },
    })
    const update = vi.fn()
    wrapper = mount(SettingsPanel, {
      props: { settings, onUpdate: update },
      slots: { default: () => h(SettingsSection, { title: 'Plugins', class: 'plugin-settings' }, () => h(draft)) },
    })
    const app = wrapper.get<HTMLDetailsElement>('.app-settings')
    const plugins = wrapper.get<HTMLDetailsElement>('.plugin-settings')
    expect(app.element.open).toBe(false)
    expect(plugins.element.open).toBe(false)

    await app.get('summary').trigger('click')
    expect(app.element.open).toBe(true)
    expect(plugins.element.open).toBe(false)
    await wrapper.get('#your-name').setValue('Alex')
    expect(update).toHaveBeenLastCalledWith({ name: 'Alex' })
    const updates = update.mock.calls.length
    await plugins.get('summary').trigger('click')
    const input = plugins.get<HTMLInputElement>('[aria-label="Plugin draft"]')
    await input.setValue('Unfinished preference')
    await app.get('summary').trigger('click')
    expect(app.element.open).toBe(false)
    expect(plugins.element.open).toBe(true)
    await plugins.get('summary').trigger('click')
    await plugins.get('summary').trigger('click')
    expect(plugins.get('[aria-label="Plugin draft"]').element).toBe(input.element)
    expect(input.element.value).toBe('Unfinished preference')
    expect(mounted).toHaveBeenCalledOnce()
    expect(disposed).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledTimes(updates)
  })

  it('keeps each plugin collapsed independently and applies controls without making expansion a preference', async () => {
    const state = manager()
    await flushPromises()
    const section = state.wrapper.get<HTMLDetailsElement>('.plugin-manager')
    const links = state.wrapper.get<HTMLDetailsElement>('[data-plugin-id="test.links"]')
    const other = state.wrapper.get<HTMLDetailsElement>('[data-plugin-id="test.notes"]')
    expect(section.element.open).toBe(false)
    expect(links.element.open).toBe(false)
    expect(other.element.open).toBe(false)
    expect(links.get('summary').text()).toContain('Disabled')
    await section.get(':scope > summary').trigger('click')
    await links.get('summary').trigger('click')
    await other.get('summary').trigger('click')
    await links.get('summary').trigger('click')
    expect(links.element.open).toBe(false)
    expect(other.element.open).toBe(true)
    expect(state.update).not.toHaveBeenCalled()

    await links.get('summary').trigger('click')
    await links.get('[aria-label="Enable Links"]').trigger('click')
    expect(state.update).toHaveBeenLastCalledWith(plugin.id, { enabled: true })
    expect(links.get('summary').text()).toContain('Enabled')
    await links.get('[aria-label="Show Links widget"]').trigger('click')
    expect(state.update).toHaveBeenLastCalledWith(plugin.id, { widget: true })
    await links.get('[aria-label="Links panel placement"]').setValue('left')
    expect(state.update).toHaveBeenLastCalledWith(plugin.id, { panelSide: 'left' })
    await links.get('[aria-label="Configure Links"]').trigger('click')
    expect(state.wrapper.emitted('configure')).toEqual([[plugin.id]])
    const updates = state.update.mock.calls.length
    await section.get(':scope > summary').trigger('click')
    await section.get(':scope > summary').trigger('click')
    expect(links.element.open).toBe(true)
    expect(other.element.open).toBe(true)
    expect(state.preferences[plugin.id]).toMatchObject({ enabled: true, widget: true, panelSide: 'left' })
    expect(state.update).toHaveBeenCalledTimes(updates)
  })

  it('shows collapsed problem states and restores plugins to a visible summary while retaining preferences', async () => {
    const state = manager({
      [plugin.id]: { enabled: true, widget: true, connectionIds: ['saved-connection'] },
      'test.unavailable': { connectionIds: ['other-connection'] },
    }, { [plugin.id]: 'Could not activate this plugin.' })
    await flushPromises()
    const links = state.wrapper.get<HTMLDetailsElement>('[data-plugin-id="test.links"]')
    const missing = state.wrapper.get<HTMLDetailsElement>('.missing-plugin')
    expect(links.element.open).toBe(false)
    expect(links.get('summary').text()).toContain('Needs attention')
    expect(missing.element.open).toBe(false)
    expect(missing.get('summary').text()).toContain('test.unavailable')
    expect(missing.get('summary').text()).toMatch(/unavailable/i)

    await state.wrapper.get('.plugin-manager > summary').trigger('click')
    await links.get('summary').trigger('click')
    await links.get('[aria-label="Hide Links"]').trigger('click')
    expect(document.activeElement).toBe(state.wrapper.get('.hidden-plugins summary').element)
    await state.wrapper.get('.hidden-plugins summary').trigger('click')
    await state.wrapper.get('[aria-label="Restore Links"]').trigger('click')
    const restored = state.wrapper.get<HTMLDetailsElement>('[data-plugin-id="test.links"]')
    expect(document.activeElement).toBe(restored.get('summary').element)
    expect(restored.element.open).toBe(false)
    expect(state.preferences[plugin.id]).toMatchObject({
      hidden: false, enabled: false, widget: true, connectionIds: ['saved-connection'],
    })
    expect(state.preferences['test.unavailable']?.connectionIds).toEqual(['other-connection'])
  })
})
