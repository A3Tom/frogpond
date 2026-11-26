<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { PluginContext, QueryResult, SafeConnection, ViewContext } from '../../src/plugins/sdk'
const props = defineProps<{ context: PluginContext; view: ViewContext; summary?: boolean }>()
const connections = ref<SafeConnection[]>(props.context.connections.list())
const results = ref<Record<string, QueryResult>>({})
const loading = ref(false)
const filter = ref(props.context.storage.read({ filter: '' }).filter)
let generation = 0
let requestController: AbortController | undefined
const isSettings = props.view.kind === 'settings'
const selected = computed(() => connections.value)
function items(result: QueryResult) {
  const data = result.data as { items?: { id: string; title: string }[] } | undefined
  return (data?.items ?? []).filter(item => item.title.toLowerCase().includes(filter.value.toLowerCase()))
}
function count(result: QueryResult) { return (result.data as { requestCount?: number } | undefined)?.requestCount }
function saveFilter() { props.context.storage.write({ filter: filter.value }) }
async function load(refresh = false) {
  if (isSettings || props.view.signal.aborted) return
  requestController?.abort()
  requestController = new AbortController()
  const signal = AbortSignal.any([props.view.signal, requestController.signal])
  const run = ++generation
  loading.value = true
  await Promise.all(connections.value.map(async connection => {
    try {
      const result = await props.context.query(connection.id, 'items', {}, {
        signal, refresh, seenAt: results.value[connection.id]?.fetchedAt,
        onStale: stale => { if (!signal.aborted && generation === run) results.value[connection.id] = stale },
      })
      if (!signal.aborted && generation === run) results.value[connection.id] = result
    } catch (error) { if (!signal.aborted) props.view.reportError(error) }
  }))
  if (!signal.aborted && generation === run) loading.value = false
}
const unsubscribeConnections = props.context.connections.subscribe(() => {
  connections.value = props.context.connections.list()
  const ids = new Set(connections.value.map(connection => connection.id))
  for (const id of Object.keys(results.value)) if (!ids.has(id) || connections.value.find(connection => connection.id === id)?.status !== 'connected') delete results.value[id]
  void load()
})
const unsubscribeStorage = props.context.storage.subscribe(() => { filter.value = props.context.storage.read({ filter: '' }).filter })
onBeforeUnmount(() => { requestController?.abort(); unsubscribeConnections(); unsubscribeStorage() })
void load()
</script>

<template>
  <div class="fp-stack">
    <template v-if="isSettings">
      <label class="fp-label">Filter item titles<input v-model="filter" class="fp-input" placeholder="Any title" maxlength="100" @change="saveFilter" /></label>
      <p class="fp-muted">Select shared connections in Customize. This filter belongs only to this plugin.</p>
    </template>
    <template v-else>
      <div class="fp-row"><span class="fp-muted">{{ summary ? 'A little overview' : 'Across your workspaces' }}</span><button class="fp-button" type="button" :disabled="loading" @click="load(true)">{{ loading ? 'Refreshing…' : 'Refresh' }}</button></div>
      <p v-if="!selected.length" class="fp-muted">Choose a connection for this plugin in Customize.</p>
      <section v-for="connection in selected" :key="connection.id" class="fp-card fp-stack">
        <div class="fp-row"><strong>{{ connection.name }}</strong><span class="fp-muted">{{ connection.status }}</span></div>
        <template v-if="results[connection.id]">
          <p v-if="results[connection.id]!.error" class="fp-error" role="status">{{ results[connection.id]!.error }}</p>
          <p v-if="results[connection.id]!.data && summary">{{ items(results[connection.id]!).length }} items</p>
          <ul v-else-if="results[connection.id]!.data" class="fp-list"><li v-for="item in items(results[connection.id]!)" :key="item.id">{{ item.title }}</li></ul>
          <p v-if="results[connection.id]!.data" class="fp-muted">{{ results[connection.id]!.status }} · Source reads: {{ count(results[connection.id]!) }}</p>
        </template>
        <p v-else class="fp-muted">{{ loading ? 'Loading…' : 'No result yet.' }}</p>
      </section>
    </template>
  </div>
</template>
