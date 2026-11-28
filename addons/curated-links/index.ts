import { createApp } from 'vue'
import type { PluginContext, PluginInstance } from '../../src/plugins/sdk'
import LinksView from './LinksView.vue'

export function createPlugin(context: PluginContext): PluginInstance {
  return {
    panel(element, view) {
      if (view.signal.aborted) return () => {}
      const app = createApp(LinksView, { context, view })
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
