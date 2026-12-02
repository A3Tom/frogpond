import { createApp, type Component } from 'vue'
import type { MountView, PluginContext, PluginInstance } from '../../src/plugins/sdk'
import SearchView from './SearchView.vue'
import SearchSettings from './SearchSettings.vue'

export function createPlugin(context: PluginContext): PluginInstance {
  const mount = (component: Component): MountView => (element, view) => {
    if (view.signal.aborted) return () => {}
    const app = createApp(component, { context, view })
    let disposed = false
    const dispose = () => {
      if (disposed) return
      disposed = true
      view.signal.removeEventListener('abort', dispose)
      app.unmount()
    }
    app.config.errorHandler = error => view.reportError(error)
    try { app.mount(element) } catch (error) { dispose(); throw error }
    view.signal.addEventListener('abort', dispose, { once: true })
    if (view.signal.aborted) dispose()
    return dispose
  }
  return { panel: mount(SearchView), widget: mount(SearchView), settings: mount(SearchSettings) }
}
