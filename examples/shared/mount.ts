import { createApp, type Component } from 'vue'
import type { Dispose, ViewContext } from '../../src/plugins/sdk'

/** Each compiled plugin carries its own Vue; no host component instances cross this boundary. */
export function mountVue(component: Component, element: HTMLElement, view: ViewContext, props: Record<string, unknown>): Dispose {
  const app = createApp(component, props)
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    view.signal.removeEventListener('abort', dispose)
    app.unmount()
  }
  app.config.errorHandler = error => view.reportError(error)
  if (view.signal.aborted) return () => {}
  try { app.mount(element) } catch (error) { dispose(); throw error }
  view.signal.addEventListener('abort', dispose, { once: true })
  if (view.signal.aborted) dispose()
  return dispose
}
