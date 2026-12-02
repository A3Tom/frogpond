import { createApp, type Component } from 'vue'
import type { MountView, PluginContext, PluginInstance } from '../../src/plugins/sdk'
import LinksView from './LinksView.vue'
import FavouritesView from './FavouritesView.vue'
import SettingsView from './SettingsView.vue'
import { searchLinks } from './search'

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
  return { panel: mount(LinksView), widget: mount(FavouritesView), settings: mount(SettingsView), search: request => searchLinks(context, request) }
}
