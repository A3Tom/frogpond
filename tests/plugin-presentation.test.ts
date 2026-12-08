import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InstalledPlugin, ViewContext } from '../src/plugins/sdk'

const modules = vi.hoisted(() => ({ loadCatalog: vi.fn(), importPackage: vi.fn() }))
vi.mock('../src/plugins/catalog', async importOriginal => ({
  ...await importOriginal<typeof import('../src/plugins/catalog')>(), ...modules,
}))
import { parseCatalog } from '../src/plugins/catalog'
import App from '../src/App.vue'
import { readRecord, writeRecord } from '../src/plugins/records'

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
    expect(parseCatalog({ version: 1, packages: [{ ...plugin, icon: 'pipelines' }] }).packages).toHaveLength(1)
    expect(parseCatalog({ version: 1, packages: [{ ...plugin, icon: 'search' }] }).packages).toHaveLength(1)
    expect(parseCatalog({ version: 1, packages: [{ ...plugin, icon: 'azure' }] }).packages).toHaveLength(1)
    expect(parseCatalog({ version: 1, packages: [{ ...plugin, icon: undefined, views: { panel: { sizes: ['regular'], positions: ['left'] } } }] }).packages).toHaveLength(1)
    expect(() => parseCatalog({ version: 1, packages: [{ ...plugin, icon: 'arbitrary-markup' }] })).toThrow('launcher icon')
    expect(() => parseCatalog({ version: 1, packages: [{ ...plugin, views: { panel: { ...plugin.views.panel, presentation: 'arbitrary' } } }] })).toThrow('panel presentation')
  })

  it('accepts widgets under the clock while retaining side-only panel positions', () => {
    const views = { ...plugin.views, widget: { sizes: ['compact'], positions: ['clock', 'left'] } }
    expect(parseCatalog({ version: 1, packages: [{ ...plugin, views }] }).packages).toHaveLength(1)
    expect(() => parseCatalog({ version: 1, packages: [{ ...plugin, views: { panel: { sizes: ['regular'], positions: ['clock'] } } }] })).toThrow('view options')
    expect(() => parseCatalog({ version: 1, packages: [{ ...plugin, views: { widget: { sizes: ['compact'], positions: ['center'] } } }] })).toThrow('view options')
  })

  it('accepts the all-connections default and rejects unsupported selection modes', () => {
    expect(parseCatalog({ version: 1, packages: [{ ...plugin, defaultConnections: 'all' }] }).packages).toHaveLength(1)
    expect(() => parseCatalog({ version: 1, packages: [{ ...plugin, defaultConnections: 'selected' }] })).toThrow('default connection selection')
  })

  it('opens the first hotbar panel with 1 when its visible widget has no focus handler', async () => {
    const links: InstalledPlugin = {
      ...plugin, id: 'test.links', name: 'Links', icon: 'links',
      views: { ...plugin.views, widget: { sizes: ['compact'], positions: ['clock'] } },
    }
    modules.loadCatalog.mockResolvedValue({ version: 1, packages: [links] })
    modules.importPackage.mockResolvedValue({ createPlugin: () => ({
      panel: (element: HTMLElement) => { element.textContent = 'All links'; return () => {} },
      widget: (element: HTMLElement) => { element.textContent = 'Favourite links'; return () => {} },
    }) })
    app = mount(App, { attachTo: document.body })
    await flushPromises()
    await app.get('.customize-button').trigger('click')
    await app.get('[aria-label="Enable Links"]').trigger('click')
    await app.get('[aria-label="Show Links widget"]').trigger('click')
    await app.get('[aria-label="Close what\'s in yer pond"]').trigger('click')
    await flushPromises()

    const launcher = app.get<HTMLButtonElement>('.plugin-launcher [aria-label="Links"]')
    expect(launcher.attributes('aria-keyshortcuts')).toBe('1')
    expect(app.get('.clock-widgets').text()).toBe('Favourite links')
    const shortcut = new KeyboardEvent('keydown', { key: '1', code: 'Digit1', bubbles: true, cancelable: true })
    launcher.element.focus()
    launcher.element.dispatchEvent(shortcut)
    await flushPromises()

    expect(shortcut.defaultPrevented).toBe(true)
    expect(launcher.attributes('aria-expanded')).toBe('true')
    const panel = app.get('.plugin-panel')
    expect(panel.text()).toContain('All links')
    panel.get('.panel-close').element.dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1', bubbles: true, cancelable: true }))
    await flushPromises()
    expect(app.get('.plugin-panel').element).toBe(panel.element)
  })

  it('moves a widget between the clock group and side column, preserves placement, and honours visibility', async () => {
    const clockPlugin: InstalledPlugin = { ...plugin, views: { ...plugin.views, widget: { sizes: ['compact'], positions: ['clock', 'right'] } } }
    modules.loadCatalog.mockResolvedValue({ version: 1, packages: [clockPlugin] })
    const disposeWidget = vi.fn()
    const mountWidget = vi.fn((element: HTMLElement) => { element.textContent = 'Favourite shortcuts'; return disposeWidget })
    modules.importPackage.mockResolvedValue({ createPlugin: () => ({
      panel: (element: HTMLElement) => { element.textContent = 'All repositories'; return () => {} },
      widget: mountWidget,
    }) })
    app = mount(App, { attachTo: document.body })
    await flushPromises()
    await app.get('.customize-button').trigger('click')
    await app.get('[aria-label="Enable Repositories"]').trigger('click')
    expect(app.find('.clock-widgets').exists()).toBe(false)
    await app.get('[aria-label="Show Repositories widget"]').trigger('click')
    await flushPromises()
    expect(app.get('.clock-widget .clock-widgets').text()).toBe('Favourite shortcuts')
    expect(app.find('.plugin-widgets').exists()).toBe(false)
    expect(app.get('[aria-label="Repositories widget placement"] option[value="clock"]').text()).toBe('Under clock')
    await app.get('[aria-label="Repositories widget placement"]').setValue('right')
    await flushPromises()
    expect(app.find('.clock-widgets').exists()).toBe(false)
    expect(app.get('.widget-column--right').text()).toContain('Favourite shortcuts')
    expect(disposeWidget).toHaveBeenCalledTimes(1)
    await app.get('[aria-label="Repositories widget placement"]').setValue('clock')
    await flushPromises()
    const upper = app.findAll('button').find(button => button.text() === 'Upper')!
    await upper.trigger('click')
    expect(app.find('.clock-widget--upper .clock-widgets').exists()).toBe(true)
    expect(readRecord(`preferences.${plugin.id}`)).toMatchObject({ widget: true, widgetSide: 'clock' })
    app.unmount()
    app = mount(App, { attachTo: document.body })
    await flushPromises()
    expect(app.get('.clock-widget--upper .clock-widgets').text()).toBe('Favourite shortcuts')
    await app.get('.customize-button').trigger('click')
    await app.get('[aria-label="Show Repositories widget"]').trigger('click')
    await flushPromises()
    expect(app.find('.clock-widgets').exists()).toBe(false)
    expect(readRecord(`preferences.${plugin.id}`)).toMatchObject({ enabled: true, widget: false, widgetSide: 'clock' })
    expect(mountWidget).toHaveBeenCalledTimes(4)
  })

  it.each([
    ['Repositories', 'repository'],
    ['Links', 'links'],
    ['Pipelines', 'pipelines'],
    ['Fuzzy Find', 'search'],
    ['Azure Resources', 'azure'],
  ] as const)('toggles the accessible %s icon drawer and restores focus after Escape', async (name, icon) => {
    modules.loadCatalog.mockResolvedValue({ version: 1, packages: [{ ...plugin, name, icon }] })
    app = mount(App, { attachTo: document.body })
    await flushPromises()
    await app.get('.customize-button').trigger('click')
    await app.get(`[aria-label="Enable ${name}"]`).trigger('click')
    const trigger = app.get(`.plugin-launcher [aria-label="${name}"]`)
    expect(trigger.attributes('title')).toBe(`${name} (1)`)
    expect(trigger.find('span').exists()).toBe(false)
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

  it('keeps icon launchers compact while switching panels and clears the active state when closed', async () => {
    const notes: InstalledPlugin = { ...plugin, id: 'test.notes', name: 'Notes', path: 'addons/test.notes/', icon: undefined }
    modules.loadCatalog.mockResolvedValue({ version: 1, packages: [plugin, notes] })
    app = mount(App, { attachTo: document.body })
    await flushPromises()
    await app.get('.customize-button').trigger('click')
    await app.get('[aria-label="Enable Repositories"]').trigger('click')
    await app.get('[aria-label="Enable Notes"]').trigger('click')
    const repositories = app.get('.plugin-launcher [aria-label="Repositories"]')
    const notesTrigger = app.get('.plugin-launcher [aria-label="Notes"]')
    expect(repositories.find('.plugin-launcher-label').exists()).toBe(false)
    expect(notesTrigger.get('.plugin-launcher-label').text()).toBe('Notes')

    await repositories.trigger('click')
    await flushPromises()
    expect(repositories.find('.plugin-launcher-label').exists()).toBe(false)
    expect(repositories.attributes('aria-expanded')).toBe('true')
    expect(notesTrigger.attributes('aria-expanded')).toBe('false')
    expect(app.get('.plugin-panel').attributes('id')).toBe(repositories.attributes('aria-controls'))

    await notesTrigger.trigger('click')
    await flushPromises()
    expect(repositories.find('.plugin-launcher-label').exists()).toBe(false)
    expect(repositories.attributes('aria-expanded')).toBe('false')
    expect(notesTrigger.attributes('aria-expanded')).toBe('true')
    expect(app.findAll('.plugin-panel')).toHaveLength(1)
    expect(app.get('.plugin-panel').attributes('id')).toBe(notesTrigger.attributes('aria-controls'))
    await app.get('[aria-label="Close notes"]').trigger('click')
    expect(notesTrigger.attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(notesTrigger.element)

    await repositories.trigger('click')
    await flushPromises()
    expect(repositories.find('.plugin-launcher-label').exists()).toBe(false)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await app.vm.$nextTick()
    expect(app.find('.plugin-panel').exists()).toBe(false)
    expect(repositories.attributes('aria-expanded')).toBe('false')
    expect(repositories.find('.plugin-launcher-label').exists()).toBe(false)
    expect(document.activeElement).toBe(repositories.element)
  })

  it('places accessible panel actions before close, updates their state, and isolates switched views', async () => {
    const notes: InstalledPlugin = { ...plugin, id: 'test.notes', name: 'Notes', path: 'addons/test.notes/' }
    modules.loadCatalog.mockResolvedValue({ version: 1, packages: [plugin, notes] })
    const refresh = vi.fn()
    const views: ViewContext[] = []
    modules.importPackage.mockResolvedValue({ createPlugin: () => ({
      panel: (element: HTMLElement, view: ViewContext) => {
        views.push(view)
        view.setPanelActions?.([{ id: 'refresh', label: 'Refresh page details', icon: 'refresh', onClick: refresh }])
        element.textContent = 'Plugin content'
        return () => {}
      },
    }) })
    app = mount(App, { attachTo: document.body })
    await flushPromises()
    await app.get('.customize-button').trigger('click')
    await app.get('[aria-label="Enable Repositories"]').trigger('click')
    await app.get('[aria-label="Enable Notes"]').trigger('click')
    await app.get('.plugin-launcher [aria-label="Repositories"]').trigger('click')
    await flushPromises()
    const header = app.get('.plugin-panel .panel-header')
    expect(header.findAll('button').map(button => button.attributes('aria-label'))).toEqual(['Refresh page details', 'Close repositories'])
    const action = header.get('[aria-label="Refresh page details"]')
    expect(action.text()).toBe('')
    expect(action.attributes('title')).toBe('Refresh page details')
    expect(action.find('svg').exists()).toBe(true)
    expect(document.activeElement).toBe(header.get('.panel-close').element)
    await action.trigger('click')
    expect(refresh).toHaveBeenCalledOnce()
    views[0]!.setPanelActions?.([{ id: 'refresh', label: 'Refresh page details', icon: 'refresh', disabled: true, onClick: refresh }])
    await app.vm.$nextTick()
    expect(action.attributes('disabled')).toBeDefined()
    await action.trigger('click')
    expect(refresh).toHaveBeenCalledOnce()

    await app.get('.plugin-launcher [aria-label="Notes"]').trigger('click')
    await flushPromises()
    expect(app.get('.plugin-panel .panel-header').text()).toContain('Notes')
    views[0]!.setPanelActions?.([{ id: 'late', label: 'Late old action', icon: 'refresh', onClick: refresh }])
    await app.vm.$nextTick()
    expect(app.find('[aria-label="Late old action"]').exists()).toBe(false)
    expect(app.find('[aria-label="Refresh page details"]').exists()).toBe(true)
    await app.get('[aria-label="Close notes"]').trigger('click')
    expect(app.find('.plugin-panel').exists()).toBe(false)
    views[1]!.setPanelActions?.([{ id: 'late', label: 'Late closed action', icon: 'refresh', onClick: refresh }])
    await app.get('.plugin-launcher [aria-label="Repositories"]').trigger('click')
    await flushPromises()
    expect(app.find('[aria-label="Late closed action"]').exists()).toBe(false)
    expect(app.get('.plugin-panel .panel-header').findAll('button')).toHaveLength(2)
  })

  it('hides plugins from Customize and the launcher, persists visibility, and restores them disabled', async () => {
    const data = { version: 3, favourites: ['keep me'] }
    writeRecord(`plugin.${plugin.id}`, data)
    app = mount(App, { attachTo: document.body })
    await flushPromises()
    await app.get('.customize-button').trigger('click')
    await app.get('[aria-label="Enable Repositories"]').trigger('click')
    expect(app.find('.plugin-launcher').exists()).toBe(true)
    await app.get('[aria-label="Hide Repositories"]').trigger('click')
    expect(app.find('[aria-label="Enable Repositories"]').exists()).toBe(false)
    expect(app.find('.plugin-launcher').exists()).toBe(false)
    expect(app.get('.hidden-plugins summary').text()).toBe('Hidden plugins (1)')
    expect(app.get('.hidden-plugins').attributes('open')).toBeUndefined()
    expect(document.activeElement).toBe(app.get('.hidden-plugins summary').element)
    expect(readRecord(`preferences.${plugin.id}`)).toMatchObject({ hidden: true, enabled: false })
    expect(readRecord(`plugin.${plugin.id}`)).toEqual(data)

    app.unmount()
    app = mount(App, { attachTo: document.body })
    await flushPromises()
    await app.get('.customize-button').trigger('click')
    expect(app.find('[aria-label="Enable Repositories"]').exists()).toBe(false)
    await app.get('.hidden-plugins summary').trigger('click')
    await app.get('[aria-label="Restore Repositories"]').trigger('click')
    const enabled = app.get('[aria-label="Enable Repositories"]')
    expect(enabled.attributes('aria-checked')).toBe('false')
    const restoredSection = app.get(`[data-plugin-id="${plugin.id}"]`)
    expect(restoredSection.attributes('open')).toBeUndefined()
    expect(document.activeElement).toBe(restoredSection.get('summary').element)
    expect(app.find('.hidden-plugins').exists()).toBe(false)
    expect(readRecord(`plugin.${plugin.id}`)).toEqual(data)
    await enabled.trigger('click')
    expect(app.find('.plugin-launcher').exists()).toBe(true)
  })

  it('allows a hidden unavailable plugin to be restored without dropping its saved preferences', async () => {
    modules.loadCatalog.mockResolvedValue({ version: 1, packages: [] })
    const saved = { version: 1, hidden: true, enabled: false, widget: true, panelSide: 'left', widgetSide: 'left', panelSize: 'regular', widgetSize: 'compact', connectionIds: ['retained'] }
    writeRecord('preferences.demo.uninstalled', saved)
    app = mount(App, { attachTo: document.body })
    await flushPromises()
    await app.get('.customize-button').trigger('click')
    expect(app.find('.missing-plugin').exists()).toBe(false)
    expect(app.get('.hidden-plugins').text()).toContain('Package unavailable')
    await app.get('[aria-label="Restore demo.uninstalled"]').trigger('click')
    expect(app.get('.missing-plugin').text()).toContain('demo.uninstalled')
    expect(readRecord('preferences.demo.uninstalled')).toEqual({ ...saved, hidden: false })
  })
})
