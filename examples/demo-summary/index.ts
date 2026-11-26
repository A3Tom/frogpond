import type { PluginContext, PluginInstance } from '../../src/plugins/sdk'
import DemoView from '../shared/DemoView.vue'
import { mountVue } from '../shared/mount'
export function createPlugin(context: PluginContext): PluginInstance {
  return {
    widget: (element, view) => mountVue(DemoView, element, view, { context, view, summary: true }),
    settings: (element, view) => mountVue(DemoView, element, view, { context, view, summary: true }),
  }
}
