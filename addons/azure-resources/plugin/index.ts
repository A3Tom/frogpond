import { createApp } from 'vue'
import type { PluginContext, PluginInstance } from '../../../src/plugins/sdk'
import AzureView from './AzureView.vue'
import { createAzureInventory } from './inventory'
import { createAzureSearch } from './search'

export function createPlugin(context: PluginContext): PluginInstance {
  const inventory = createAzureInventory(context)
  return {
    search: createAzureSearch(inventory),
    panel(element, view) {
      if (view.signal.aborted) return () => {}
      const app = createApp(AzureView, { context, view, inventory })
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
