<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ConnectionBroker } from '../plugins/connections'
import type { Connection, InstalledSource, SafeConnection } from '../plugins/sdk'
import SettingsSection from './SettingsSection.vue'

const props = defineProps<{ sources: InstalledSource[]; broker: ConnectionBroker }>()
const connections = ref<Connection[]>([])
const safeConnections = ref<SafeConnection[]>([])
const listError = ref('')
const errors = ref<Record<string, string>>({})
const busy = ref<string | null>(null)
const formOpen = ref(false)
const editingId = ref<string | null>(null)
const sourceId = ref('')
const name = ref('')
const fields = ref<Record<string, string>>({})
const renameId = ref<string | null>(null)
const renameName = ref('')
const source = computed(() => props.sources.find(candidate => candidate.id === sourceId.value))
let unsubscribe: (() => void) | undefined

function refresh() {
  try { connections.value = props.broker.list(); safeConnections.value = props.broker.safeList(); listError.value = '' }
  catch (error) { listError.value = message(error) }
}
function message(error: unknown) { return error instanceof Error ? error.message : 'The connection could not be updated.' }
function status(id: string) { return safeConnections.value.find(connection => connection.id === id)?.status ?? 'unavailable' }
function sourceName(id: string) { return props.sources.find(candidate => candidate.id === id)?.name ?? id }
function loadFields(connection?: Connection) {
  fields.value = Object.fromEntries((source.value?.fields ?? []).map(field => [field.key, field.type === 'secret' ? '' : connection?.config[field.key] ?? field.default ?? '']))
}
watch(sourceId, () => loadFields(editingId.value ? connections.value.find(connection => connection.id === editingId.value) : undefined))
function add() {
  editingId.value = null; sourceId.value = props.sources[0]?.id ?? ''; name.value = ''; renameId.value = null
  loadFields(); formOpen.value = true; delete errors.value.form
}
function edit(connection: Connection) {
  editingId.value = connection.id; sourceId.value = connection.sourceId; name.value = connection.name; renameId.value = null
  loadFields(connection); formOpen.value = true; delete errors.value.form
}
function closeForm() { formOpen.value = false; editingId.value = null; fields.value = {}; name.value = '' }
async function run(key: string, operation: () => Promise<unknown>) {
  busy.value = key; delete errors.value[key]
  try { await operation(); return true }
  catch (error) { errors.value[key] = message(error); return false }
  finally { busy.value = null; refresh() }
}
async function save() {
  if (!source.value || !name.value.trim()) return
  const existingIds = new Set(connections.value.map(connection => connection.id))
  const succeeded = await run('form', () => editingId.value
    ? props.broker.update(editingId.value, name.value.trim(), { ...fields.value })
    : props.broker.create(sourceId.value, name.value.trim(), { ...fields.value }))
  if (succeeded) { closeForm(); return }
  // Failed setup retains a disconnected record. Edit that record instead of creating duplicates.
  const added = connections.value.find(connection => !existingIds.has(connection.id))
  if (!editingId.value && added) {
    errors.value[added.id] = errors.value.form ?? 'Setup failed. Edit or reconnect to try again.'
    delete errors.value.form; closeForm()
  }
}
function startRename(connection: Connection) { renameId.value = connection.id; renameName.value = connection.name; closeForm() }
async function rename(id: string) {
  if (renameName.value.trim() && await run(id, () => props.broker.rename(id, renameName.value.trim()))) renameId.value = null
}
async function remove(connection: Connection) {
  if (!await run(connection.id, () => props.broker.remove(connection.id))) return
  if (editingId.value === connection.id) closeForm()
  if (renameId.value === connection.id) renameId.value = null
  delete errors.value[connection.id]
}
onMounted(() => { refresh(); unsubscribe = props.broker.subscribe(refresh) })
onBeforeUnmount(() => { unsubscribe?.(); fields.value = {} })
</script>

<template>
  <SettingsSection class="connection-manager" title="Connections" description="Shared data sources for your plugins">
    <p v-if="listError" class="manager-error" role="status">{{ listError }}</p>
    <p v-if="!sources.length" class="manager-note">Install a data source to add connections. Each plugin can use the connections you select for it.</p>
    <p v-else-if="!connections.length" class="manager-note">Add a named connection, then share it between your plugins.</p>
    <article v-for="connection in connections" :key="connection.id" class="connection-card">
      <div class="connection-heading"><h4>{{ connection.name }}</h4><span class="connection-status" :class="{ 'is-connected': status(connection.id) === 'connected' }">{{ status(connection.id) }}</span></div>
      <p class="manager-note">{{ sourceName(connection.sourceId) }}</p>
      <form v-if="renameId === connection.id" class="rename-connection" @submit.prevent="rename(connection.id)">
        <label class="sr-only" :for="`rename-${connection.id}`">Connection name</label>
        <input :id="`rename-${connection.id}`" v-model="renameName" class="text-field" required maxlength="80" autocomplete="off" />
        <div class="connection-actions"><button class="text-button" type="submit" :disabled="!!busy">Save name</button><button class="text-button" type="button" :disabled="!!busy" @click="renameId = null">Cancel</button></div>
      </form>
      <div v-else class="connection-actions">
        <button class="text-button" type="button" :aria-label="`Rename ${connection.name}`" :disabled="!!busy" @click="startRename(connection)">Rename</button>
        <button v-if="sources.some(candidate => candidate.id === connection.sourceId)" class="text-button" type="button" :aria-label="`Edit ${connection.name}`" :disabled="!!busy" @click="edit(connection)">Edit</button>
        <button v-if="sources.some(candidate => candidate.id === connection.sourceId)" class="text-button" type="button" :aria-label="`Reconnect ${connection.name}`" :disabled="!!busy" @click="run(connection.id, () => broker.reconnect(connection.id))">Reconnect</button>
        <button v-if="connection.connected" class="text-button" type="button" :aria-label="`Disconnect ${connection.name}`" :disabled="!!busy" @click="run(connection.id, () => broker.disconnect(connection.id))">Disconnect</button>
        <button class="text-button" type="button" :aria-label="`Delete ${connection.name}`" :disabled="!!busy" @click="remove(connection)">Delete</button>
      </div>
      <p v-if="busy === connection.id" class="manager-note" role="status">Updating connection…</p>
      <p v-if="errors[connection.id]" class="manager-error" role="status">{{ errors[connection.id] }}</p>
    </article>
    <form v-if="formOpen" class="connection-form" @submit.prevent="save">
      <h4>{{ editingId ? 'Edit connection' : 'New connection' }}</h4>
      <label v-if="!editingId" class="form-field">Data source<select v-model="sourceId" class="text-field" required><option v-for="candidate in sources" :key="candidate.id" :value="candidate.id">{{ candidate.name }}</option></select></label>
      <label class="form-field">Connection name<input v-model="name" class="text-field" required maxlength="80" autocomplete="off" placeholder="For example, Engineering" /></label>
      <label v-for="field in source?.fields ?? []" :key="field.key" class="form-field">{{ field.label }}
        <input v-model="fields[field.key]" class="text-field" :type="field.type === 'secret' ? 'password' : field.type" :required="field.required && !(editingId && field.type === 'secret')" :placeholder="editingId && field.type === 'secret' ? 'Leave blank to keep saved value' : undefined" :autocomplete="field.type === 'secret' ? 'new-password' : 'off'" />
      </label>
      <p v-if="errors.form" class="manager-error" role="status">{{ errors.form }}</p>
      <div class="connection-actions"><button class="soft-button" type="submit" :disabled="!!busy || !source">{{ busy === 'form' ? 'Connecting…' : editingId ? 'Save & connect' : 'Connect' }}</button><button class="text-button" type="button" :disabled="!!busy" @click="closeForm">Cancel</button></div>
    </form>
    <button v-else-if="sources.length" class="soft-button add-connection" type="button" :disabled="!!busy" @click="add">Add connection</button>
  </SettingsSection>
</template>

<style scoped>
.connection-card { padding: 13px 0; border-top: 1px solid var(--line); }
.connection-card:first-of-type { border-top: 0; padding-top: 0; }
.connection-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: 4px; }
h4 { margin: 0; font-size: 14px; font-weight: 500; overflow-wrap: anywhere; }
.connection-status { color: var(--muted); font-size: 11px; flex-shrink: 0; }
.connection-status.is-connected { color: var(--accent); }
.manager-note { color: var(--muted); font-size: 12px; line-height: 1.6; }
.manager-error { color: #f2c2a5; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; margin-top: 7px; }
.connection-actions { display: flex; gap: 13px; flex-wrap: wrap; align-items: center; margin-top: 8px; }
.connection-actions .text-button { font-size: 12px; }
.connection-form { display: grid; gap: 13px; border-top: 1px solid var(--line); padding-top: 16px; margin-top: 12px; }
.form-field { display: grid; gap: 7px; font-size: 12px; color: var(--muted); }
.form-field select { background: #20332a; }
.add-connection { margin-top: 12px; }
.rename-connection { margin-top: 10px; }
</style>
