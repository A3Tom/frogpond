<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { Json, PluginContext, SearchProvider, SearchProviderResult, ViewContext } from '../../src/plugins/sdk'
import { emptyPreferences, rankResults, readPreferences, type FinderPreferences } from './model'

const props = defineProps<{ context: PluginContext; view: ViewContext }>()
const input = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const listId = `fuzzy-results-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`
const query = ref('')
const active = ref(0)
const loading = ref(false)
const error = ref('')
const preferences = shallowRef<FinderPreferences>(emptyPreferences())
const providers = ref<SearchProvider[]>([])
const snapshots = ref<SearchProviderResult[]>([])
const selectedProviders = computed(() => providers.value.filter(provider => !preferences.value.disabledProviderIds.includes(provider.id)))
const matches = computed(() => rankResults(query.value, selectedProviders.value, snapshots.value))
const warnings = computed(() => snapshots.value.filter(result => result.error).map(result => ({
  id: result.providerId,
  name: providers.value.find(provider => provider.id === result.providerId)?.name ?? result.providerId,
  message: result.error,
})))
const hasQuery = computed(() => !!query.value.trim())
let loaded = false
let revision = 0
let request: AbortController | undefined

function readSettings() {
  try {
    preferences.value = readPreferences(props.context.storage.read<Json>(emptyPreferences()))
    error.value = ''
    providers.value = props.context.search?.list() ?? []
  } catch (cause) { error.value = cause instanceof Error ? cause.message : 'Search settings could not be read.' }
}
readSettings()

function prune() {
  const ids = new Set(selectedProviders.value.map(provider => provider.id))
  snapshots.value = snapshots.value.filter(snapshot => ids.has(snapshot.providerId))
}
async function load(refresh = false) {
  request?.abort()
  const current = ++revision
  prune()
  if (!props.context.search || error.value || !hasQuery.value || props.view.signal.aborted) { loading.value = false; return }
  const controller = new AbortController()
  request = controller
  const signal = AbortSignal.any([controller.signal, props.view.signal])
  const ids = selectedProviders.value.map(provider => provider.id)
  if (!ids.length) { snapshots.value = []; loading.value = false; loaded = true; return }
  loading.value = true
  try {
    const results = await props.context.search.query(ids, { signal, refresh })
    if (signal.aborted || current !== revision) return
    // Providers decide whether cached entries are still usable after a connection change.
    snapshots.value = results
    loaded = true
  } catch (cause) {
    if (signal.aborted || current !== revision) return
    error.value = cause instanceof Error ? cause.message : 'Search data could not be loaded. Try Refresh.'
  } finally { if (current === revision && !props.view.signal.aborted) loading.value = false }
}
function searchChanged() {
  providers.value = props.context.search?.list() ?? []
  // A connection or account may have changed. Never show its previous entries while rereading.
  snapshots.value = []
  loaded = false
  if (hasQuery.value) void load()
}
const unsubscribeSearch = props.context.search?.subscribe(searchChanged)
const unsubscribeStorage = props.context.storage.subscribe(() => { readSettings(); searchChanged() })
watch(query, () => {
  active.value = 0
  if (!hasQuery.value) { request?.abort(); revision++; loading.value = false; return }
  if (!loaded && !loading.value) void load()
})
watch(matches, () => { active.value = Math.min(active.value, Math.max(0, matches.value.length - 1)) })

function focus() {
  input.value?.focus({ preventScroll: true })
  input.value?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  input.value?.select()
}
onMounted(() => {
  props.view.setFocusHandler?.(focus)
  if (props.view.kind === 'panel') void nextTick(focus)
})
onBeforeUnmount(() => { request?.abort(); revision++; unsubscribeSearch?.(); unsubscribeStorage() })
function handleKey(event: KeyboardEvent) {
  if (event.isComposing) return
  if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && matches.value.length) {
    event.preventDefault()
    const direction = event.key === 'ArrowDown' ? 1 : -1
    active.value = (active.value + direction + matches.value.length) % matches.value.length
    void nextTick(() => list.value?.querySelector<HTMLElement>(`[data-result-index="${active.value}"]`)?.scrollIntoView?.({ block: 'nearest' }))
  } else if (event.key === 'Enter' && matches.value.length) {
    event.preventDefault()
    list.value?.querySelector<HTMLElement>(`[data-result-index="${active.value}"]`)?.click()
  } else if (event.key === 'Escape') {
    query.value = ''
  }
}
function openProvider(providerId: string) { props.context.search?.open(providerId) }
function refresh() { error.value = ''; readSettings(); void load(true) }
</script>

<template>
  <div class="fuzzy-finder fp-stack" :class="{ 'fuzzy-finder-widget': view.kind === 'widget' }">
    <label class="fuzzy-label" :for="`${listId}-input`">Search plugins</label>
    <div class="fuzzy-search-row">
      <input :id="`${listId}-input`" ref="input" v-model="query" class="fp-input fuzzy-input" type="search" role="combobox" autocomplete="off" spellcheck="false" placeholder="Find links, repositories…" aria-autocomplete="list" :aria-controls="hasQuery ? listId : undefined" :aria-expanded="hasQuery && matches.length > 0" :aria-activedescendant="hasQuery && matches.length ? `${listId}-${active}` : undefined" @keydown="handleKey" />
      <button v-if="hasQuery" class="fp-button fuzzy-refresh" type="button" :disabled="loading" aria-label="Refresh search data" title="Refresh search data" @click="refresh">↻</button>
    </div>
    <p v-if="!context.search" class="fp-error">Update Frogpond to use shared plugin search.</p>
    <p v-if="error" class="fp-error" role="alert">{{ error }}</p>
    <template v-if="hasQuery && context.search">
      <p v-if="loading" class="fp-muted" role="status">Loading search data…</p>
      <p v-if="!selectedProviders.length" class="fp-muted">Choose plugins to search in Customize → Plugins → Fuzzy Find → Configure.</p>
      <p v-else-if="!loading && !matches.length && !error" class="fp-muted" role="status">No matches.</p>
      <ul :id="listId" ref="list" class="fuzzy-results" role="listbox" aria-label="Search results">
        <li v-for="(match, index) in matches" :id="`${listId}-${index}`" :key="`${match.providerId}:${match.id}`" role="option" :aria-selected="index === active" @pointermove="active = index">
          <component :is="match.url ? 'a' : 'button'" :href="match.url" :type="match.url ? undefined : 'button'" :data-result-index="index" class="fuzzy-result" tabindex="-1" @click="!match.url && openProvider(match.providerId)">
            <span class="fuzzy-result-title">{{ match.title }}</span>
            <span class="fuzzy-result-description">{{ match.description || match.url || 'Open plugin' }}</span>
            <span class="fuzzy-result-provider">{{ match.providerName }}</span>
          </component>
        </li>
      </ul>
      <p v-for="warning in warnings" :key="warning.id" class="fp-error" role="status">{{ warning.name }}: {{ warning.message }}</p>
      <p v-if="matches.length" class="fp-muted fuzzy-help">↑ ↓ to choose · Enter to open · Esc to close</p>
    </template>
  </div>
</template>

<style>
[data-plugin="fuzzy.finder"] .fuzzy-finder { min-width: 0; text-align: left; gap: .6rem; }
[data-plugin="fuzzy.finder"] .fuzzy-label { color: var(--muted); font-size: .75rem; }
[data-plugin="fuzzy.finder"] .fuzzy-search-row { display: flex; gap: .4rem; min-width: 0; }
[data-plugin="fuzzy.finder"] .fuzzy-input { width: 100%; min-width: 0; font-size: .95rem; }
[data-plugin="fuzzy.finder"] .fuzzy-refresh { flex: 0 0 auto; font-size: 1.15rem; }
[data-plugin="fuzzy.finder"] .fuzzy-results { list-style: none; padding: 0; margin: 0; max-height: min(21rem, 45vh); overflow-y: auto; overscroll-behavior: contain; }
[data-plugin="fuzzy.finder"] .fuzzy-result { display: grid; width: 100%; gap: .18rem; border: 0; border-radius: .5rem; padding: .65rem .7rem; color: inherit; background: transparent; text-align: left; text-decoration: none; cursor: pointer; font: inherit; }
[data-plugin="fuzzy.finder"] .fuzzy-results [aria-selected="true"] .fuzzy-result,
[data-plugin="fuzzy.finder"] .fuzzy-result:hover,
[data-plugin="fuzzy.finder"] .fuzzy-result:focus-visible { background: rgba(255,255,255,.1); }
[data-plugin="fuzzy.finder"] .fuzzy-result-title { font-size: .9rem; font-weight: 600; overflow-wrap: anywhere; }
[data-plugin="fuzzy.finder"] .fuzzy-result-description { color: var(--muted); font-size: .75rem; overflow-wrap: anywhere; }
[data-plugin="fuzzy.finder"] .fuzzy-result-provider { color: var(--accent); font-size: .66rem; }
[data-plugin="fuzzy.finder"] .fuzzy-help { font-size: .68rem; }
[data-plugin="fuzzy.finder"] .fuzzy-finder-widget .fuzzy-label { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; white-space: nowrap; }
</style>
