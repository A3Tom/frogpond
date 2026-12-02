<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { ConnectionBroker } from '../plugins/connections'
import { compatibleConnections, connectionMode } from '../plugins/connectionSelection'
import { parseHotkey } from '../plugins/hotkeys'
import type { InstalledPlugin, InstalledSource, PluginPreferences, SafeConnection, WidgetPosition } from '../plugins/sdk'
import SettingsSection from './SettingsSection.vue'

const props = defineProps<{
  plugins: InstalledPlugin[]
  preferences: Record<string, PluginPreferences>
  issues: Record<string, string>
  sources: InstalledSource[]
  broker: ConnectionBroker
}>()
const emit = defineEmits<{
  update: [id: string, patch: Partial<PluginPreferences>]
  configure: [id: string]
}>()
const connections = ref<SafeConnection[]>([])
const connectionError = ref('')
const hotkeyErrors = ref<Record<string, string>>({})
let unsubscribe: (() => void) | undefined
function refreshConnections() {
  try { connections.value = props.broker.safeList(); connectionError.value = '' }
  catch (error) { connectionError.value = error instanceof Error ? error.message : 'Connections are unavailable.' }
}
onMounted(() => { refreshConnections(); unsubscribe = props.broker.subscribe(refreshConnections) })
onBeforeUnmount(() => unsubscribe?.())
const manager = ref<HTMLElement>()
const hiddenSummary = ref<HTMLElement>()
const visiblePlugins = computed(() => props.plugins.filter(plugin => !props.preferences[plugin.id]?.hidden))
const missing = computed(() => Object.keys(props.preferences).filter(id => !props.preferences[id]?.hidden && !props.plugins.some(plugin => plugin.id === id)))
const hiddenIds = computed(() => [...new Set([...props.plugins.map(plugin => plugin.id), ...Object.keys(props.preferences)])].filter(id => props.preferences[id]?.hidden))
const hasIssues = computed(() => [...visiblePlugins.value.map(plugin => plugin.id), ...missing.value].some(id => props.issues[id]))
function pluginName(id: string) { return props.plugins.find(plugin => plugin.id === id)?.name ?? id }
async function hide(id: string) {
  emit('update', id, { hidden: true, enabled: false })
  await nextTick()
  if (props.preferences[id]?.hidden) hiddenSummary.value?.focus()
}
async function restore(id: string) {
  emit('update', id, { hidden: false, enabled: false })
  await nextTick()
  const card = [...(manager.value?.querySelectorAll<HTMLElement>('[data-plugin-id]') ?? [])].find(element => element.dataset.pluginId === id)
  card?.querySelector<HTMLElement>('summary')?.focus()
}
function preferences(plugin: InstalledPlugin): PluginPreferences {
  return props.preferences[plugin.id] ?? {
    version: 1, enabled: false, widget: false, panelSide: 'right', widgetSide: 'right',
    panelSize: 'regular', widgetSize: 'compact', connectionIds: [],
  }
}
function compatible(plugin: InstalledPlugin) {
  return compatibleConnections(plugin, props.sources, connections.value)
}
function usesAllConnections(plugin: InstalledPlugin) {
  return connectionMode(plugin, preferences(plugin)) === 'all'
}
function selectedIds(plugin: InstalledPlugin) {
  return usesAllConnections(plugin) ? compatible(plugin).map(connection => connection.id) : preferences(plugin).connectionIds
}
function selectAllConnections(plugin: InstalledPlugin, checked: boolean) {
  emit('update', plugin.id, checked ? { connectionMode: 'all' } : { connectionMode: 'selected', connectionIds: selectedIds(plugin) })
}
function selectConnection(plugin: InstalledPlugin, id: string, checked: boolean) {
  const current = selectedIds(plugin)
  emit('update', plugin.id, { connectionMode: 'selected', connectionIds: checked ? [...new Set([...current, id])] : current.filter(value => value !== id) })
}
function unavailableIds(plugin: InstalledPlugin) {
  const available = compatible(plugin).map(connection => connection.id)
  return selectedIds(plugin).filter(id => !available.includes(id))
}
function updateHotkey(plugin: InstalledPlugin, event: Event) {
  const input = event.target as HTMLInputElement
  const text = input.value.trim()
  const parsed = text ? parseHotkey(text) : null
  if (text && !parsed) {
    hotkeyErrors.value[plugin.id] = 'Use a modified shortcut such as Mod+K, Ctrl+Shift+F, or Alt+Space.'
    return
  }
  delete hotkeyErrors.value[plugin.id]
  input.value = parsed?.value ?? ''
  emit('update', plugin.id, { hotkey: parsed?.value ?? '' })
}
</script>

<template>
  <SettingsSection class="plugin-manager" title="Plugins" :description="`${visiblePlugins.length + missing.length} visible · ${hiddenIds.length} hidden`">
    <template v-if="hasIssues" #status><span class="plugin-status plugin-status--issue">Needs attention</span></template>
    <div ref="manager">
      <p v-if="!plugins.length && !missing.length" class="manager-note">No plugins installed yet. Install a local package, reload Frogpond, then enable it here.</p>
      <SettingsSection v-for="plugin in visiblePlugins" :key="plugin.id" class="plugin-card" :data-plugin-id="plugin.id" :title="plugin.name" :description="`Version ${plugin.version}`" heading-level="h4">
        <template #status><span class="plugin-status" :class="{ 'plugin-status--enabled': preferences(plugin).enabled, 'plugin-status--issue': issues[plugin.id] }">{{ issues[plugin.id] ? 'Needs attention' : preferences(plugin).enabled ? 'Enabled' : 'Disabled' }}</span></template>
        <div class="setting-row plugin-heading">
          <span>Enable plugin</span>
          <button class="toggle" type="button" role="switch" :aria-label="`Enable ${plugin.name}`" :aria-checked="preferences(plugin).enabled" @click="emit('update', plugin.id, { enabled: !preferences(plugin).enabled })"><span /></button>
        </div>
        <p v-if="issues[plugin.id]" class="manager-error" role="status">{{ issues[plugin.id] }}</p>
        <template v-if="preferences(plugin).enabled">
          <div v-if="plugin.views.widget" class="setting-row">
            <span>{{ plugin.views.panel?.presentation === 'dialog' ? 'Always display search box' : 'Show widget' }}</span>
            <button class="toggle" type="button" role="switch" :aria-label="plugin.views.panel?.presentation === 'dialog' ? `Always display ${plugin.name} search box` : `Show ${plugin.name} widget`" :aria-checked="preferences(plugin).widget" @click="emit('update', plugin.id, { widget: !preferences(plugin).widget })"><span /></button>
          </div>
          <template v-if="plugin.views.panel">
            <div class="shortcut-setting">
              <label :for="`shortcut-${plugin.id}`" class="field-label">Keyboard shortcut</label>
              <input :id="`shortcut-${plugin.id}`" class="text-field" :aria-label="`${plugin.name} keyboard shortcut`" :aria-describedby="`shortcut-help-${plugin.id}`" :aria-invalid="!!hotkeyErrors[plugin.id]" :value="preferences(plugin).hotkey ?? ''" placeholder="Mod+K" maxlength="80" autocomplete="off" spellcheck="false" data-hotkey-input @change="updateHotkey(plugin, $event)" />
              <p :id="`shortcut-help-${plugin.id}`" class="manager-note">Mod accepts Ctrl or Command. Leave empty to turn off. Works when the Frogpond page has keyboard focus; browser shortcuts may take priority.</p>
              <p v-if="hotkeyErrors[plugin.id]" class="manager-error" role="status">{{ hotkeyErrors[plugin.id] }}</p>
            </div>
            <label v-if="plugin.views.panel.positions.length > 1 && plugin.views.panel.presentation !== 'dialog'" class="setting-row">
              <span>Panel placement</span>
              <select class="manager-select" :aria-label="`${plugin.name} panel placement`" :value="preferences(plugin).panelSide" @change="emit('update', plugin.id, { panelSide: ($event.target as HTMLSelectElement).value as 'left' | 'right' })"><option v-for="side in plugin.views.panel.positions" :key="side" :value="side">{{ side }}</option></select>
            </label>
            <label v-if="plugin.views.panel.sizes.length > 1" class="setting-row">
              <span>Panel size</span>
              <select class="manager-select" :aria-label="`${plugin.name} panel size`" :value="preferences(plugin).panelSize" @change="emit('update', plugin.id, { panelSize: ($event.target as HTMLSelectElement).value as 'regular' | 'wide' })"><option v-for="size in plugin.views.panel.sizes" :key="size" :value="size">{{ size }}</option></select>
            </label>
          </template>
          <template v-if="plugin.views.widget && preferences(plugin).widget">
            <label v-if="plugin.views.widget.positions.length > 1" class="setting-row">
              <span>Widget placement</span>
              <select class="manager-select" :aria-label="`${plugin.name} widget placement`" :value="preferences(plugin).widgetSide" @change="emit('update', plugin.id, { widgetSide: ($event.target as HTMLSelectElement).value as WidgetPosition })"><option v-for="side in plugin.views.widget.positions" :key="side" :value="side">{{ side === 'clock' ? 'Under clock' : side }}</option></select>
            </label>
            <label v-if="plugin.views.widget.sizes.length > 1" class="setting-row">
              <span>Widget size</span>
              <select class="manager-select" :aria-label="`${plugin.name} widget size`" :value="preferences(plugin).widgetSize" @change="emit('update', plugin.id, { widgetSize: ($event.target as HTMLSelectElement).value as 'compact' | 'regular' })"><option v-for="size in plugin.views.widget.sizes" :key="size" :value="size">{{ size }}</option></select>
            </label>
          </template>
          <fieldset v-if="plugin.requires?.length" class="connection-choices">
            <legend>Connections</legend>
            <p v-if="connectionError" class="manager-error" role="status">{{ connectionError }}</p>
            <label class="connection-choice">
              <input type="checkbox" :aria-label="`Use all compatible connections for ${plugin.name}`" :checked="usesAllConnections(plugin)" @change="selectAllConnections(plugin, ($event.target as HTMLInputElement).checked)" />
              <span>Use all compatible connections<small>Includes connections added later. Uncheck a connection below to choose specific connections.</small></span>
            </label>
            <label v-for="connection in compatible(plugin)" :key="connection.id" class="connection-choice">
              <input type="checkbox" :aria-label="`Use ${connection.name} for ${plugin.name}`" :checked="selectedIds(plugin).includes(connection.id)" @change="selectConnection(plugin, connection.id, ($event.target as HTMLInputElement).checked)" />
              <span>{{ connection.name }}<small v-if="connection.status !== 'connected'">{{ connection.status }}</small></span>
            </label>
            <label v-for="id in unavailableIds(plugin)" :key="id" class="connection-choice">
              <input type="checkbox" :aria-label="`Use ${connections.find(connection => connection.id === id)?.name ?? id} for ${plugin.name}`" checked @change="selectConnection(plugin, id, false)" />
              <span>{{ connections.find(connection => connection.id === id)?.name ?? id }}<small>Unavailable — deselect to remove this binding</small></span>
            </label>
            <p v-if="!compatible(plugin).length" class="manager-note">Add a compatible connection below to use this plugin.</p>
            <p v-else-if="!selectedIds(plugin).length" class="manager-note">Choose one or more connections.</p>
          </fieldset>
          <button v-if="plugin.views.settings" class="text-button configure-plugin" type="button" :aria-label="`Configure ${plugin.name}`" @click="emit('configure', plugin.id)">Configure</button>
        </template>
        <button class="text-button hide-plugin" type="button" :aria-label="`Hide ${plugin.name}`" @click="hide(plugin.id)">Hide plugin</button>
      </SettingsSection>
      <SettingsSection v-for="id in missing" :key="id" class="plugin-card missing-plugin" :data-plugin-id="id" :title="id" description="Package unavailable" heading-level="h4">
        <template v-if="issues[id]" #status><span class="plugin-status plugin-status--issue">Needs attention</span></template>
        <p class="manager-note">Package unavailable. Saved settings and data are retained for reinstall.</p>
        <p v-if="issues[id]" class="manager-error" role="status">{{ issues[id] }}</p>
        <button class="text-button hide-plugin" type="button" :aria-label="`Hide ${id}`" @click="hide(id)">Hide plugin</button>
      </SettingsSection>
      <details v-if="hiddenIds.length" class="hidden-plugins">
        <summary ref="hiddenSummary">Hidden plugins ({{ hiddenIds.length }})</summary>
        <p class="manager-note">Hidden plugins are disabled. Their settings and data are kept.</p>
        <div v-for="id in hiddenIds" :key="id" class="setting-row hidden-plugin">
          <div><h4>{{ pluginName(id) }}</h4><span v-if="!plugins.some(plugin => plugin.id === id)" class="manager-note">Package unavailable</span></div>
          <button class="text-button" type="button" :aria-label="`Restore ${pluginName(id)}`" @click="restore(id)">Restore</button>
        </div>
      </details>
    </div>
  </SettingsSection>
</template>

<style scoped>
.plugin-status { flex-shrink: 0; max-width: 85px; color: var(--muted); font-size: 11px; line-height: 1.5; text-align: right; }
.plugin-status--enabled { color: var(--accent); }
.plugin-status--issue { color: #f2c2a5; }
.plugin-heading { padding-top: 0; }
h4 { margin: 0 0 3px; font-size: 14px; font-weight: 500; overflow-wrap: anywhere; }
.manager-note { color: var(--muted); font-size: 12px; line-height: 1.6; }
.manager-error { color: #f2c2a5; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; margin: 7px 0; }
.manager-select { max-width: 130px; border: 1px solid var(--line); border-radius: 7px; background: #20332a; color: inherit; padding: 6px 9px; text-transform: capitalize; }
.connection-choices { border: 0; border-top: 1px solid var(--line); padding: 9px 0 0; margin: 11px 0 0; min-width: 0; }
.connection-choices legend { font-size: 12px; padding: 0 8px 0 0; color: var(--muted); }
.connection-choice { display: flex; gap: 9px; align-items: flex-start; font-size: 13px; line-height: 1.5; padding: 7px 0; overflow-wrap: anywhere; }
.connection-choice input { accent-color: var(--accent); margin-top: 3px; flex-shrink: 0; }
.connection-choice small { display: block; color: var(--muted); font-size: 11px; }
.configure-plugin { margin-top: 8px; }
.shortcut-setting { margin: 12px 0; }
.hide-plugin { display: block; margin-top: 10px; }
.hidden-plugins { border-top: 1px solid var(--line); margin-top: 13px; padding-top: 13px; }
.hidden-plugins summary { cursor: pointer; color: var(--muted); font-size: 13px; }
.hidden-plugin { gap: 12px; }
.hidden-plugin > div { min-width: 0; }
.hidden-plugin > button { flex-shrink: 0; }
.missing-plugin { opacity: .8; }
</style>
