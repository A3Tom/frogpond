import type { PluginContext, PluginInstance } from '../../src/plugins/sdk'
import LinksView from './LinksView.vue'
import { mountVue } from '../shared/mount'
export function createPlugin(context: PluginContext): PluginInstance {
  const mount: NonNullable<PluginInstance['panel']> = (element, view) => mountVue(LinksView, element, view, { context, view })
  return { panel: mount, widget: mount, settings: mount }
}
