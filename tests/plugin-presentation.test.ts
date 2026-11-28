import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InstalledPlugin } from '../src/plugins/sdk'

const modules = vi.hoisted(() => ({ loadCatalog: vi.fn(), importPackage: vi.fn() }))
vi.mock('../src/plugins/catalog', async importOriginal => ({
  ...await importOriginal<typeof import('../src/plugins/catalog')>(), ...modules,
}))
import { parseCatalog } from '../src/plugins/catalog'
import App from '../src/App.vue'

const plugin: InstalledPlugin = {
  id: 'test.repositories', name: 'Repositories', kind: 'plugin', apiVersion: 1,
  version: '1', entry: 'index.js', path: 'addons/test.repositories/', revision: 'test', icon: 'repository',
  views: { panel: { sizes: ['wide', 'regular'], positions: ['right', 'left'], presentation: 'drawer' } },
}
let app: VueWrapper | undefined

beforeEach(() => {
  localStorage.clear()
  modules.loadCatalog.mockResolvedValue({ version: 1, packages: [plugin] })
  modules.importPackage.mockResolvedValue({ createPlugin: () => ({
    panel: (element: HTMLElement) => { element.textContent = 'Your repositories'; return () => {} },
  }) })
})
afterEach(() => { app?.unmount(); app = undefined; document.body.replaceChildren() })

describe('plugin launchers and drawers', () => {
  it('keeps old packages compatible and rejects unsupported icon/presentation declarations', () => {
    expect(parseCatalog({ version: 1, packages: [plugin] }).packages).toHaveLength(1)
    expect(parseCatalog({ version: 1, packages: [{ ...plugin, icon: 'links' }] }).packages).toHaveLength(1)
    expect(parseCatalog({ version: 1, packages: [{ ...plugin, icon: undefined, views: { panel: { sizes: ['regular'], positions: ['left'] } } }] }).packages).toHaveLength(1)
    expect(() => parseCatalog({ version: 1, packages: [{ ...plugin, icon: 'arbitrary-markup' }] })).toThrow('launcher icon')
    expect(() => parseCatalog({ version: 1, packages: [{ ...plugin, views: { panel: { ...plugin.views.panel, presentation: 'arbitrary' } } }] })).toThrow('panel presentation')
  })

  it.each([
    ['Repositories', 'repository'],
    ['Links', 'links'],
  ] as const)('toggles the accessible %s icon drawer and restores focus after Escape', async (name, icon) => {
    modules.loadCatalog.mockResolvedValue({ version: 1, packages: [{ ...plugin, name, icon }] })
    app = mount(App, { attachTo: document.body })
    await flushPromises()
    await app.get('.customize-button').trigger('click')
    await app.get(`[aria-label="Enable ${name}"]`).trigger('click')
    const trigger = app.get(`.plugin-launcher [aria-label="${name}"]`)
    expect(trigger.attributes('title')).toBe(name)
    expect(trigger.text()).toBe('')
    expect(trigger.find('svg').exists()).toBe(true)
    expect(trigger.attributes('aria-expanded')).toBe('false')
    await trigger.trigger('click')
    await flushPromises()
    expect(app.find('.settings-panel').exists()).toBe(false)
    expect(app.get('.plugin-panel').classes()).toContain('plugin-panel--drawer')
    expect(app.get('.plugin-panel').classes()).toContain('plugin-panel--wide')
    expect(app.get('.plugin-panel').text()).toContain('Your repositories')
    expect(trigger.attributes('aria-expanded')).toBe('true')
    await trigger.trigger('click')
    expect(app.find('.plugin-panel').exists()).toBe(false)
    await trigger.trigger('click')
    await flushPromises()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await app.vm.$nextTick()
    expect(app.find('.plugin-panel').exists()).toBe(false)
    expect(document.activeElement).toBe(trigger.element)
  })
})
