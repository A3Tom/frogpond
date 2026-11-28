import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Dispose, InstalledPlugin, PanelAction, PluginContext, ViewContext } from '../src/plugins/sdk'

const modules = vi.hoisted(() => ({ loadCatalog: vi.fn(), importPackage: vi.fn() }))
vi.mock('../src/plugins/catalog', () => ({ ...modules, loadSource: vi.fn(), packageUrl: () => 'http://localhost/plugin.css' }))
import { createPluginRuntime } from '../src/plugins/runtime'
import { PREFIX, readRecord, writeRecord } from '../src/plugins/records'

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
  it('normalizes an upgraded widget placement to under-clock while preserving its visibility and saved data', async () => {
    modules.loadCatalog.mockResolvedValue({ version: 1, packages: [{ ...plugin, views: { ...plugin.views, widget: { sizes: ['compact'], positions: ['clock'] } } }] })
    writeRecord(`preferences.${plugin.id}`, { version: 1, enabled: true, widget: false, panelSide: 'left', widgetSide: 'left', panelSize: 'regular', widgetSize: 'compact', connectionIds: ['keep'] })
    writeRecord(`plugin.${plugin.id}`, { entries: ['retained'] })
    await runtime.initialize()
    expect(runtime.preferences[plugin.id]).toMatchObject({ enabled: true, widget: false, widgetSide: 'clock', connectionIds: ['keep'] })
    runtime.updatePreferences(plugin.id, { widget: true })
    expect(readRecord(`preferences.${plugin.id}`)).toMatchObject({ enabled: true, widget: true, widgetSide: 'clock', connectionIds: ['keep'] })
    expect(readRecord(`plugin.${plugin.id}`)).toEqual({ entries: ['retained'] })
  })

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

  it('scopes header actions to panel mounts and ignores replaced or aborted callbacks', async () => {
    const views: ViewContext[] = []
    modules.importPackage.mockResolvedValue({ createPlugin: () => ({
      panel: (_element: HTMLElement, view: ViewContext) => { views.push(view); return () => {} },
      widget: (_element: HTMLElement, view: ViewContext) => { views.push(view); return () => {} },
    }) })
    await runtime.initialize()
    runtime.updatePreferences(plugin.id, { enabled: true })
    const publish = vi.fn<(actions: PanelAction[]) => void>()
    const controller = new AbortController()
    await runtime.mount(plugin.id, 'panel', document.createElement('div'), controller.signal, undefined, publish)
    await runtime.mount(plugin.id, 'widget', document.createElement('div'), new AbortController().signal, undefined, publish)
    expect(views[1]!.setPanelActions).toBeUndefined()
    const click = vi.fn()
    const action: PanelAction = { id: 'refresh', label: 'Refresh details', icon: 'refresh', onClick: click }
    views[0]!.setPanelActions?.([action])
    const replaced = publish.mock.lastCall![0][0]!
    views[0]!.setPanelActions?.([{ ...action, disabled: true }])
    await replaced.onClick()
    await publish.mock.lastCall![0][0]!.onClick()
    expect(click).not.toHaveBeenCalled()
    views[0]!.setPanelActions?.([action])
    const active = publish.mock.lastCall![0][0]!
    await active.onClick()
    expect(click).toHaveBeenCalledOnce()
    controller.abort()
    expect(publish.mock.lastCall![0]).toEqual([])
    const deliveries = publish.mock.calls.length
    views[0]!.setPanelActions?.([action])
    await active.onClick()
    expect(click).toHaveBeenCalledOnce()
    expect(publish).toHaveBeenCalledTimes(deliveries)
  })

  it('clears actions and reports a rejected header action through the view error boundary', async () => {
    const cleanup = vi.fn()
    modules.importPackage.mockResolvedValue({ createPlugin: () => ({
      panel: (element: HTMLElement, view: ViewContext) => {
        element.textContent = 'Plugin content'
        view.setPanelActions?.([{ id: 'refresh', label: 'Refresh details', icon: 'refresh', onClick: async () => { throw new Error('Refresh failed') } }])
        return cleanup
      }, widget: () => () => {},
    }) })
    await runtime.initialize()
    runtime.updatePreferences(plugin.id, { enabled: true })
    const element = document.createElement('div')
    const publish = vi.fn<(actions: PanelAction[]) => void>()
    const onError = vi.fn()
    await runtime.mount(plugin.id, 'panel', element, new AbortController().signal, onError, publish)
    await publish.mock.lastCall![0][0]!.onClick()
    expect(onError).toHaveBeenCalledWith('Refresh failed')
    expect(cleanup).toHaveBeenCalledOnce()
    expect(element.textContent).toBe('')
    expect(publish.mock.lastCall![0]).toEqual([])
  })

  it('hides an active plugin, disposes every view, and retains its data and choices for restore', async () => {
    let context: PluginContext
    const viewDisposed = vi.fn()
    const activationDisposed = vi.fn()
    modules.importPackage.mockResolvedValue({ createPlugin: (value: PluginContext) => {
      context = value
      const mount = (element: HTMLElement) => { element.textContent = 'Saved links'; return viewDisposed }
      return { panel: mount, widget: mount, dispose: activationDisposed }
    } })
    await runtime.initialize()
    runtime.updatePreferences(plugin.id, { enabled: true, widget: true, connectionIds: ['keep-this-connection'] })
    const panel = document.createElement('div'); const widget = document.createElement('div')
    await runtime.mount(plugin.id, 'panel', panel, new AbortController().signal)
    await runtime.mount(plugin.id, 'widget', widget, new AbortController().signal)
    context!.storage.write({ version: 4, links: ['https://example.com'] })

    runtime.updatePreferences(plugin.id, { hidden: true })
    await Promise.resolve()
    expect(runtime.preferences[plugin.id]).toMatchObject({ hidden: true, enabled: false, widget: true, connectionIds: ['keep-this-connection'] })
    expect(viewDisposed).toHaveBeenCalledTimes(2)
    expect(activationDisposed).toHaveBeenCalledTimes(1)
    expect(context!.signal.aborted).toBe(true)
    expect(panel.textContent).toBe('')
    expect(widget.textContent).toBe('')
    expect(readRecord(`plugin.${plugin.id}`)).toEqual({ version: 4, links: ['https://example.com'] })
    await expect(runtime.mount(plugin.id, 'panel', panel, new AbortController().signal)).rejects.toThrow('disabled')

    runtime.dispose()
    runtime = createPluginRuntime()
    await runtime.initialize()
    expect(runtime.preferences[plugin.id]).toMatchObject({ hidden: true, enabled: false })
    runtime.updatePreferences(plugin.id, { enabled: true })
    expect(runtime.preferences[plugin.id]?.enabled).toBe(false)
    runtime.updatePreferences(plugin.id, { hidden: false })
    expect(runtime.preferences[plugin.id]).toMatchObject({ hidden: false, enabled: false, widget: true, connectionIds: ['keep-this-connection'] })
    runtime.updatePreferences(plugin.id, { enabled: true })
    await runtime.mount(plugin.id, 'panel', panel, new AbortController().signal)
    expect(context!.storage.read(null)).toEqual({ version: 4, links: ['https://example.com'] })
  })

  it('accepts older preferences, keeps hidden plugins disabled after cross-tab edits, and retains invalid hidden values', async () => {
    const older = { version: 1, enabled: true, widget: false, panelSide: 'left', widgetSide: 'left', panelSize: 'regular', widgetSize: 'compact', connectionIds: [] }
    writeRecord(`preferences.${plugin.id}`, older)
    await runtime.initialize()
    expect(runtime.preferences[plugin.id]).toMatchObject({ hidden: false, enabled: true })
    const key = PREFIX + `preferences.${plugin.id}`
    const updateFromTab = (value: unknown) => {
      const raw = JSON.stringify({ version: 1, value })
      localStorage.setItem(key, raw)
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: raw }))
      return raw
    }
    updateFromTab({ ...older, hidden: true })
    expect(runtime.preferences[plugin.id]).toMatchObject({ hidden: true, enabled: false })
    const invalid = updateFromTab({ ...older, hidden: 'yes' })
    expect(runtime.issues[plugin.id]).toContain('retained')
    runtime.updatePreferences(plugin.id, { hidden: false })
    expect(localStorage.getItem(key)).toBe(invalid)
  })
})
