import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Dispose, InstalledPlugin, PluginContext } from '../src/plugins/sdk'

const modules = vi.hoisted(() => ({ loadCatalog: vi.fn(), importPackage: vi.fn() }))
vi.mock('../src/plugins/catalog', () => ({ ...modules, loadSource: vi.fn(), packageUrl: () => 'http://localhost/plugin.css' }))
import { createPluginRuntime } from '../src/plugins/runtime'

const plugin: InstalledPlugin = {
  id: 'test.links', name: 'Test links', apiVersion: 1, version: '1', kind: 'plugin', entry: 'index.js', path: 'addons/test.links/', revision: 'abc',
  views: { panel: { sizes: ['regular'], positions: ['left'] }, widget: { sizes: ['compact'], positions: ['left'] } },
}
let runtime: ReturnType<typeof createPluginRuntime>
beforeEach(() => {
  localStorage.clear()
  modules.loadCatalog.mockResolvedValue({ version: 1, packages: [plugin] })
  modules.importPackage.mockReset()
  runtime = createPluginRuntime()
})
afterEach(() => { runtime.dispose(); document.body.replaceChildren() })

describe('local plugin lifecycle', () => {
  it('starts off, activates once for two views, disposes on disable, and retains plugin data', async () => {
    let context: PluginContext
    const viewDisposed = vi.fn()
    const activationDisposed = vi.fn()
    const createPlugin = vi.fn((value: PluginContext) => {
      context = value
      const mount = (element: HTMLElement) => { element.textContent = 'Private app'; return viewDisposed }
      return { panel: mount, widget: mount, dispose: activationDisposed }
    })
    modules.importPackage.mockResolvedValue({ createPlugin })
    await runtime.initialize()
    expect(runtime.preferences[plugin.id]?.enabled).toBe(false)
    expect(modules.importPackage).not.toHaveBeenCalled()
    runtime.updatePreferences(plugin.id, { enabled: true, widget: true })
    const panel = document.createElement('div'); const widget = document.createElement('div')
    const closePanel = await runtime.mount(plugin.id, 'panel', panel, new AbortController().signal)
    await runtime.mount(plugin.id, 'widget', widget, new AbortController().signal)
    expect(createPlugin).toHaveBeenCalledTimes(1)
    context!.storage.write({ links: ['https://example.com'] })
    closePanel(); closePanel()
    expect(viewDisposed).toHaveBeenCalledTimes(1)
    expect(widget.textContent).toBe('Private app')
    runtime.updatePreferences(plugin.id, { enabled: false })
    await Promise.resolve()
    expect(viewDisposed).toHaveBeenCalledTimes(2)
    expect(activationDisposed).toHaveBeenCalledTimes(1)
    expect(widget.textContent).toBe('')
    expect(context!.signal.aborted).toBe(true)
    runtime.updatePreferences(plugin.id, { enabled: true })
    await runtime.mount(plugin.id, 'panel', panel, new AbortController().signal)
    expect(createPlugin).toHaveBeenCalledTimes(2)
    expect(context!.storage.read({ links: [] })).toEqual({ links: ['https://example.com'] })
  })

  it('disposes a view that finishes mounting after it was closed', async () => {
    let finish: (dispose: Dispose) => void
    const viewDisposed = vi.fn()
    modules.importPackage.mockResolvedValue({ createPlugin: () => ({
      panel: () => new Promise<Dispose>(resolve => { finish = resolve }), widget: () => () => {},
    }) })
    await runtime.initialize()
    runtime.updatePreferences(plugin.id, { enabled: true })
    const element = document.createElement('div')
    const controller = new AbortController()
    const pending = runtime.mount(plugin.id, 'panel', element, controller.signal)
    await vi.waitFor(() => expect(finish!).toBeTypeOf('function'))
    controller.abort()
    element.textContent = 'Late content'
    finish!(viewDisposed)
    const dispose = await pending
    dispose()
    expect(viewDisposed).toHaveBeenCalledTimes(1)
    expect(element.textContent).toBe('')
  })
})
