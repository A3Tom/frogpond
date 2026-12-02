import { createApp } from 'vue'
import type { PluginContext, PluginInstance } from '../../../src/plugins/sdk'
import RepositoryView from './RepositoryView.vue'
import { createRepositorySearch } from './search'

export function createPlugin(context: PluginContext): PluginInstance {
  return {
    search: createRepositorySearch(context),
    panel(element, view) {
      if (view.signal.aborted) return () => {}
      const app = createApp(RepositoryView, { context, view })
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
    },
  }
}
