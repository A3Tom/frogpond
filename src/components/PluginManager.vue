<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { ConnectionBroker } from '../plugins/connections'
import type { InstalledPlugin, InstalledSource, PluginPreferences, SafeConnection } from '../plugins/sdk'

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
let unsubscribe: (() => void) | undefined
function refreshConnections() {
  try { connections.value = props.broker.safeList(); connectionError.value = '' }
  catch (error) { connectionError.value = error instanceof Error ? error.message : 'Connections are unavailable.' }
}
onMounted(() => { refreshConnections(); unsubscribe = props.broker.subscribe(refreshConnections) })
onBeforeUnmount(() => unsubscribe?.())
const missing = computed(() => Object.keys(props.preferences).filter(id => !props.plugins.some(plugin => plugin.id === id)))
function preferences(plugin: InstalledPlugin): PluginPreferences {
  return props.preferences[plugin.id] ?? {
    version: 1, enabled: false, widget: false, panelSide: 'right', widgetSide: 'right',
    panelSize: 'regular', widgetSize: 'compact', connectionIds: [],
  }
}
function compatible(plugin: InstalledPlugin) {
  return connections.value.filter(connection => {
    const requirements = plugin.requires?.filter(requirement => requirement.sourceId === connection.sourceId) ?? []
    const source = props.sources.find(candidate => candidate.id === connection.sourceId)
    return requirements.length > 0 && requirements.every(requirement => source?.capabilities.includes(requirement.capability))
  })
}
function selectConnection(plugin: InstalledPlugin, id: string, checked: boolean) {
  const current = preferences(plugin).connectionIds
  emit('update', plugin.id, { connectionIds: checked ? [...new Set([...current, id])] : current.filter(value => value !== id) })
}
function unavailableIds(plugin: InstalledPlugin) {
  const available = compatible(plugin).map(connection => connection.id)
  return preferences(plugin).connectionIds.filter(id => !available.includes(id))
}
</script>

<template>
  <section class="settings-section plugin-manager" aria-labelledby="plugins-heading">
    <h3 id="plugins-heading" class="section-label">Plugins</h3>
    <p v-if="!plugins.length && !missing.length" class="manager-note">No plugins installed yet. Install a local package, reload Frogpond, then enable it here.</p>
    <article v-for="plugin in plugins" :key="plugin.id" class="plugin-card">
      <div class="setting-row plugin-heading">
        <div><h4>{{ plugin.name }}</h4><span class="manager-note">{{ plugin.version }}</span></div>
        <button class="toggle" type="button" role="switch" :aria-label="`Enable ${plugin.name}`" :aria-checked="preferences(plugin).enabled" @click="emit('update', plugin.id, { enabled: !preferences(plugin).enabled })"><span /></button>
      </div>
      <p v-if="issues[plugin.id]" class="manager-error" role="status">{{ issues[plugin.id] }}</p>
      <template v-if="preferences(plugin).enabled">
        <div v-if="plugin.views.widget" class="setting-row">
          <span>Show widget</span>
          <button class="toggle" type="button" role="switch" :aria-label="`Show ${plugin.name} widget`" :aria-checked="preferences(plugin).widget" @click="emit('update', plugin.id, { widget: !preferences(plugin).widget })"><span /></button>
        </div>
        <template v-if="plugin.views.panel">
          <label v-if="plugin.views.panel.positions.length > 1" class="setting-row">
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
            <select class="manager-select" :aria-label="`${plugin.name} widget placement`" :value="preferences(plugin).widgetSide" @change="emit('update', plugin.id, { widgetSide: ($event.target as HTMLSelectElement).value as 'left' | 'right' })"><option v-for="side in plugin.views.widget.positions" :key="side" :value="side">{{ side }}</option></select>
          </label>
          <label v-if="plugin.views.widget.sizes.length > 1" class="setting-row">
            <span>Widget size</span>
            <select class="manager-select" :aria-label="`${plugin.name} widget size`" :value="preferences(plugin).widgetSize" @change="emit('update', plugin.id, { widgetSize: ($event.target as HTMLSelectElement).value as 'compact' | 'regular' })"><option v-for="size in plugin.views.widget.sizes" :key="size" :value="size">{{ size }}</option></select>
          </label>
        </template>
        <fieldset v-if="plugin.requires?.length" class="connection-choices">
          <legend>Connections</legend>
          <p v-if="connectionError" class="manager-error" role="status">{{ connectionError }}</p>
          <label v-for="connection in compatible(plugin)" :key="connection.id" class="connection-choice">
            <input type="checkbox" :checked="preferences(plugin).connectionIds.includes(connection.id)" @change="selectConnection(plugin, connection.id, ($event.target as HTMLInputElement).checked)" />
            <span>{{ connection.name }}<small v-if="connection.status !== 'connected'">{{ connection.status }}</small></span>
          </label>
          <label v-for="id in unavailableIds(plugin)" :key="id" class="connection-choice">
            <input type="checkbox" checked @change="selectConnection(plugin, id, false)" />
            <span>{{ connections.find(connection => connection.id === id)?.name ?? id }}<small>Unavailable — deselect to remove this binding</small></span>
          </label>
          <p v-if="!compatible(plugin).length" class="manager-note">Add a compatible connection below to use this plugin.</p>
          <p v-else-if="!preferences(plugin).connectionIds.length" class="manager-note">Choose one or more connections.</p>
        </fieldset>
        <button v-if="plugin.views.settings" class="text-button configure-plugin" type="button" :aria-label="`Configure ${plugin.name}`" @click="emit('configure', plugin.id)">Configure</button>
      </template>
    </article>
    <article v-for="id in missing" :key="id" class="plugin-card missing-plugin">
      <h4>{{ id }}</h4>
      <p class="manager-note">Package unavailable. Saved settings and data are retained for reinstall.</p>
      <p v-if="issues[id]" class="manager-error" role="status">{{ issues[id] }}</p>
    </article>
  </section>
</template>

<style scoped>
.plugin-card { padding: 13px 0; border-top: 1px solid var(--line); }
.plugin-card:first-of-type { border-top: 0; padding-top: 0; }
.plugin-card:last-child { padding-bottom: 0; }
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
.missing-plugin { opacity: .8; }
</style>
