import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InstalledPlugin, ViewContext } from '../src/plugins/sdk'
import { hotkeysConflict, matchesHotkey, parseHotkey } from '../src/plugins/hotkeys'

const modules = vi.hoisted(() => ({ loadCatalog: vi.fn(), importPackage: vi.fn() }))
vi.mock('../src/plugins/catalog', async original => ({ ...await original<typeof import('../src/plugins/catalog')>(), ...modules }))
import App from '../src/App.vue'
import { parseCatalog } from '../src/plugins/catalog'
import { readRecord } from '../src/plugins/records'

const finder: InstalledPlugin = {
  id: 'test.finder', kind: 'plugin', name: 'Fuzzy Find', version: '1', apiVersion: 1,
  entry: 'index.js', path: 'addons/test.finder/', revision: 'search',
  views: {
    panel: { positions: ['left', 'right'], sizes: ['regular'], presentation: 'dialog' },
    widget: { positions: ['clock', 'left'], sizes: ['compact'] },
  },
}
let app: VueWrapper | undefined
beforeEach(() => {
  localStorage.clear()
  modules.loadCatalog.mockResolvedValue({ version: 1, packages: [finder] })
  modules.importPackage.mockResolvedValue({ createPlugin: () => {
    const mountView = (element: HTMLElement, view: ViewContext) => {
      const input = document.createElement('input')
      input.setAttribute('aria-label', `${view.kind} search`)
      element.append(input)
      view.setFocusHandler?.(() => input.focus())
      return () => {}
    }
    return { panel: mountView, widget: mountView }
  } })
})
afterEach(() => { app?.unmount(); app = undefined; document.body.replaceChildren() })
function key(shortcut: Partial<KeyboardEventInit> = {}) {
  const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true, ...shortcut })
  document.dispatchEvent(event)
  return event
}
async function configure() {
  app = mount(App, { attachTo: document.body })
  await flushPromises()
  await app.get('.customize-button').trigger('click')
  await app.get('[aria-label="Enable Fuzzy Find"]').trigger('click')
  await app.get('[aria-label="Fuzzy Find keyboard shortcut"]').setValue('mod+k')
  await app.get('[aria-label="Close what\'s in yer pond"]').trigger('click')
  await flushPromises()
}

describe('plugin shortcuts and search presentation', () => {
  it('normalizes modified shortcuts, detects overlaps and rejects incomplete or typing-only bindings', () => {
    expect(parseHotkey(' ctrl + shift + f ')?.value).toBe('Ctrl+Shift+F')
    expect(parseHotkey('Alt+Space')?.key).toBe('Space')
    for (const invalid of ['', 'k', 'Shift+K', 'Ctrl+Ctrl+K', 'Mod+Ctrl+K', 'Ctrl+', 'Ctrl+Escape']) expect(parseHotkey(invalid)).toBeNull()
    expect(hotkeysConflict('Mod+K', 'Ctrl+K')).toBe(true)
    expect(hotkeysConflict('Mod+K', 'Meta+K')).toBe(true)
    expect(hotkeysConflict('Ctrl+K', 'Ctrl+Shift+K')).toBe(false)
    expect(matchesHotkey(new KeyboardEvent('keydown', { key: 'k', metaKey: true }), 'Mod+K')).toBe(true)
    expect(matchesHotkey(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true }), 'Mod+K')).toBe(false)
    expect(matchesHotkey(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, repeat: true }), 'Mod+K')).toBe(false)
    expect(matchesHotkey(new KeyboardEvent('keydown', { key: '!', code: 'Digit1', ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+1')).toBe(true)
    expect(matchesHotkey(new KeyboardEvent('keydown', { key: '?', code: 'Slash', ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+/')).toBe(true)
  })

  it('validates searchable declarations and dialog presentation while retaining older catalogs', () => {
    expect(parseCatalog({ version: 1, packages: [finder] }).packages).toHaveLength(1)
    expect(parseCatalog({ version: 1, packages: [{ ...finder, searchable: true }] }).packages).toHaveLength(1)
    expect(() => parseCatalog({ version: 1, packages: [{ ...finder, searchable: 'yes' }] })).toThrow('search declaration')
  })

  it('opens and focuses a lazy popup, refocuses the open input, closes with Escape and disables its binding', async () => {
    await configure()
    expect(readRecord(`preferences.${finder.id}`)).toMatchObject({ hotkey: 'Mod+K', enabled: true, widget: false })
    expect(modules.importPackage).not.toHaveBeenCalled()
    expect(key().defaultPrevented).toBe(true)
    await flushPromises()
    expect(app!.get('.plugin-panel').classes()).toContain('plugin-panel--dialog')
    const input = app!.get<HTMLInputElement>('[aria-label="panel search"]')
    expect(document.activeElement).toBe(input.element)
    app!.get<HTMLElement>('.panel-close').element.focus()
    key({ metaKey: true, ctrlKey: false })
    await flushPromises()
    expect(document.activeElement).toBe(input.element)
    key({ key: 'Escape', ctrlKey: false })
    await flushPromises()
    expect(app!.find('.plugin-panel').exists()).toBe(false)
    expect(document.activeElement).toBe(app!.get('.customize-button').element)
    await app!.get('.customize-button').trigger('click')
    await app!.get('[aria-label="Enable Fuzzy Find"]').trigger('click')
    key()
    await flushPromises()
    expect(app!.find('.plugin-panel').exists()).toBe(false)
  })

  it('focuses the always-visible widget and preserves its setting across remounts', async () => {
    await configure()
    await app!.get('.customize-button').trigger('click')
    await app!.get('[aria-label="Always display Fuzzy Find search box"]').trigger('click')
    await flushPromises()
    key()
    await flushPromises()
    expect(app!.find('.plugin-panel').exists()).toBe(false)
    expect(document.activeElement).toBe(app!.get('[aria-label="widget search"]').element)
    expect(app!.find('.settings-panel').exists()).toBe(false)
    app!.unmount()
    app = mount(App, { attachTo: document.body })
    await flushPromises()
    expect(app.find('.clock-widgets [aria-label="widget search"]').exists()).toBe(true)
    key()
    await flushPromises()
    expect(document.activeElement).toBe(app.get('[aria-label="widget search"]').element)
  })

  it('keeps invalid shortcut edits out of storage and leaves shortcut editing uninterrupted', async () => {
    await configure()
    await app!.get('.customize-button').trigger('click')
    const input = app!.get<HTMLInputElement>('[aria-label="Fuzzy Find keyboard shortcut"]')
    await input.setValue('K')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(readRecord(`preferences.${finder.id}`)).toMatchObject({ hotkey: 'Mod+K' })
    input.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))
    await flushPromises()
    expect(app!.find('.settings-panel').exists()).toBe(true)
    await input.setValue('')
    expect(readRecord(`preferences.${finder.id}`)).toMatchObject({ hotkey: '' })
  })

  it('consumes widget focus requests so moving a widget does not steal Customize focus', async () => {
    await configure()
    await app!.get('.customize-button').trigger('click')
    await app!.get('[aria-label="Always display Fuzzy Find search box"]').trigger('click')
    await flushPromises()
    key()
    await flushPromises()
    expect(document.activeElement).toBe(app!.get('[aria-label="widget search"]').element)
    await app!.get('.customize-button').trigger('click')
    const shortcut = app!.get<HTMLInputElement>('[aria-label="Fuzzy Find keyboard shortcut"]')
    shortcut.element.focus()
    await app!.get('[aria-label="Fuzzy Find widget placement"]').setValue('left')
    await flushPromises()
    expect(app!.get('.widget-column--left [aria-label="widget search"]').element).not.toBe(document.activeElement)
    expect(document.activeElement).toBe(shortcut.element)
    key()
    await flushPromises()
    expect(document.activeElement).toBe(app!.get('[aria-label="widget search"]').element)
  })
})
