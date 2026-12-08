<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { Json, PluginContext, SearchProvider, SearchProviderResult, ViewContext } from '../../src/plugins/sdk'
import { emptyPreferences, parseQuery, providerShorthand, rankResults, readPreferences, type FinderPreferences } from './model'

const props = defineProps<{ context: PluginContext; view: ViewContext }>()
const input = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const resultsSurface = ref<HTMLElement>()
const focused = ref(false)
const dropdownHeight = ref(336)
const listId = `fuzzy-results-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`
const query = ref('')
const active = ref(0)
const loading = ref(false)
const error = ref('')
const preferences = shallowRef<FinderPreferences>(emptyPreferences())
const providers = ref<SearchProvider[]>([])
const snapshots = shallowRef<SearchProviderResult[]>([])
const selectedProviders = computed(() => providers.value.filter(provider => !preferences.value.disabledProviderIds.includes(provider.id)))
const parsedQuery = computed(() => parseQuery(query.value, providers.value))
const searchedProviders = computed(() => {
  const { providerId } = parsedQuery.value
  return providerId ? selectedProviders.value.filter(provider => provider.id === providerId) : selectedProviders.value
})
const matches = computed(() => rankResults(parsedQuery.value.term, searchedProviders.value, snapshots.value))
const warnings = computed(() => snapshots.value.flatMap(result => {
  const provider = searchedProviders.value.find(provider => provider.id === result.providerId)
  return result.error && provider ? [{ id: provider.id, name: provider.name, message: result.error }] : []
}))
const scopeHint = computed(() => {
  const { incompleteScope, providerId, term } = parsedQuery.value
  if (incompleteScope !== undefined) {
    const prefixes = selectedProviders.value.flatMap(({ id }) => {
      const alias = [providerShorthand(id), id].find(value => value.startsWith(incompleteScope))
      return alias ? [`/${alias}`] : []
    })
    return prefixes.length ? `Available search prefixes include ${prefixes.join(', ')}.` : 'No matching search prefixes.'
  }
  if (!providerId) return ''
  const provider = searchedProviders.value[0]
  if (!provider) return `No search source available for /${providerShorthand(providerId)}.`
  return term ? '' : `Enter a search term for ${provider.name}.`
})
const hasQuery = computed(() => !!query.value.trim())
const hasTerm = computed(() => !!parsedQuery.value.term)
const isActive = computed(() => props.view.kind !== 'widget' || focused.value)
const showResults = computed(() => isActive.value && (hasQuery.value || !!error.value || !props.context.search))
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

function resetSearch() {
  request?.abort()
  revision++
  loading.value = false
  loaded = false
  snapshots.value = []
}
async function load() {
  request?.abort()
  const current = ++revision
  if (!props.context.search || error.value || !hasTerm.value || !isActive.value || props.view.signal.aborted) { loading.value = false; return }
  const ids = searchedProviders.value.map(provider => provider.id)
  if (!ids.length) { snapshots.value = []; loading.value = false; loaded = true; return }
  const controller = new AbortController()
  request = controller
  const signal = AbortSignal.any([controller.signal, props.view.signal])
  loading.value = true
  try {
    const results = await props.context.search.query(ids, {
      signal,
      onUpdate: result => {
        if (signal.aborted || current !== revision) return
        snapshots.value = [...snapshots.value.filter(snapshot => snapshot.providerId !== result.providerId), result]
      },
    })
    if (signal.aborted || current !== revision) return
    // Providers decide whether cached entries are still usable after a connection change.
    snapshots.value = results
    loaded = true
  } catch (cause) {
    if (signal.aborted || current !== revision) return
    error.value = cause instanceof Error ? cause.message : 'Search data could not be loaded.'
  } finally { if (current === revision && !props.view.signal.aborted) loading.value = false }
}
function searchChanged() {
  providers.value = props.context.search?.list() ?? []
  // A connection or account may have changed. Never show its previous entries while rereading.
  resetSearch()
  if (hasTerm.value && isActive.value) void load()
}
const unsubscribeSearch = props.context.search?.subscribe(searchChanged)
const unsubscribeStorage = props.context.storage.subscribe(() => { readSettings(); searchChanged() })
watch(query, (_, previous) => {
  active.value = 0
  if (!hasTerm.value || parseQuery(previous, providers.value).providerId !== parsedQuery.value.providerId) resetSearch()
  if (!hasTerm.value) return
  if (error.value) readSettings()
  if (!loaded && !loading.value && isActive.value) void load()
})
watch(matches, () => { active.value = Math.min(active.value, Math.max(0, matches.value.length - 1)) })
watch(focused, activeNow => {
  if (activeNow && hasTerm.value && !loaded && !loading.value) void load()
  if (!activeNow && props.view.kind === 'widget') { request?.abort(); revision++; loading.value = false }
})
function measureDropdown() {
  if (props.view.kind !== 'widget' || !resultsSurface.value) return
  dropdownHeight.value = Math.max(0, Math.min(336, window.innerHeight - resultsSurface.value.getBoundingClientRect().top - 16))
}
watch([query, matches, focused], () => { void nextTick(measureDropdown) }, { flush: 'post' })
function handleFocusOut(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement).contains(event.relatedTarget)) return
  focused.value = false
}

function focus() {
  input.value?.focus({ preventScroll: true })
  input.value?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  input.value?.select()
}
onMounted(() => {
  props.view.setFocusHandler?.(focus)
  if (props.view.kind === 'panel') void nextTick(focus)
  window.addEventListener('resize', measureDropdown)
  document.addEventListener('scroll', measureDropdown, true)
})
onBeforeUnmount(() => {
  request?.abort(); revision++; unsubscribeSearch?.(); unsubscribeStorage()
  window.removeEventListener('resize', measureDropdown)
  document.removeEventListener('scroll', measureDropdown, true)
})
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
    if (props.view.kind === 'widget') input.value?.blur()
  }
}
function openProvider(providerId: string) { props.context.search?.open(providerId) }
</script>

<template>
  <div class="fuzzy-finder" :class="{ 'fuzzy-finder-widget': view.kind === 'widget' }" @focusin="focused = true" @focusout="handleFocusOut">
    <label class="fuzzy-label" :for="`${listId}-input`">Search plugins</label>
    <div class="fuzzy-search-bar">
      <input :id="`${listId}-input`" ref="input" v-model="query" class="fp-input fuzzy-input" type="search" role="combobox" autocomplete="off" spellcheck="false" placeholder="Find links, repositories…" aria-autocomplete="list" :aria-controls="showResults && hasQuery ? listId : undefined" :aria-expanded="showResults && hasQuery && matches.length > 0" :aria-activedescendant="showResults && hasQuery && matches.length ? `${listId}-${active}` : undefined" @keydown="handleKey" />
    </div>
    <div v-if="showResults" ref="resultsSurface" class="fuzzy-results-surface" :style="view.kind === 'widget' ? { maxHeight: `${dropdownHeight}px` } : undefined">
      <p v-if="!context.search" class="fp-error fuzzy-status">Update Frogpond to use shared plugin search.</p>
      <p v-if="error" class="fp-error fuzzy-status" role="alert">{{ error }}</p>
      <template v-if="hasQuery && context.search">
        <p v-if="scopeHint" class="fp-muted fuzzy-status" role="status">{{ scopeHint }}</p>
        <p v-else-if="loading" class="fp-muted fuzzy-status" role="status">Searching…</p>
        <p v-else-if="!selectedProviders.length" class="fp-muted fuzzy-status">No search sources selected.</p>
        <p v-else-if="!matches.length && !error" class="fp-muted fuzzy-status" role="status">No matches.</p>
      </template>
      <ul :id="listId" ref="list" class="fuzzy-results" role="listbox" aria-label="Search results">
        <li v-for="(match, index) in matches" :id="`${listId}-${index}`" :key="`${match.providerId}:${match.id}`" role="option" :aria-selected="index === active" @pointermove="active = index">
          <component :is="match.url ? 'a' : 'button'" :href="match.url" :type="match.url ? undefined : 'button'" :data-result-index="index" class="fuzzy-result" tabindex="-1" @click="!match.url && openProvider(match.providerId)">
            <span class="fuzzy-result-main">
              <span class="fuzzy-result-title">{{ match.title }}</span>
              <span v-if="match.description || match.url" class="fuzzy-result-description">{{ match.description || match.url }}</span>
            </span>
            <span class="fuzzy-result-provider">{{ match.providerName }}</span>
          </component>
        </li>
      </ul>
      <p v-for="warning in warnings" :key="warning.id" class="fp-error fuzzy-status" role="status">{{ warning.name }}: {{ warning.message }}</p>
    </div>
  </div>
</template>

<style>
[data-plugin="fuzzy.finder"] .fuzzy-finder { display: grid; min-width: 0; text-align: left; gap: .5rem; }
[data-plugin="fuzzy.finder"] .fuzzy-finder-widget { position: relative; }
[data-plugin="fuzzy.finder"] .fuzzy-finder-widget .fuzzy-results-surface { position: absolute; z-index: 1; top: calc(100% + .5rem); left: 0; right: 0; }
[data-plugin="fuzzy.finder"] .fuzzy-label { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; white-space: nowrap; }
[data-plugin="fuzzy.finder"] .fuzzy-search-bar,
[data-plugin="fuzzy.finder"] .fuzzy-results-surface { min-width: 0; border: 1px solid rgba(255,255,255,.15); border-radius: .75rem; background: rgba(18,27,24,.86); box-shadow: 0 .4rem 1.5rem rgba(0,0,0,.16); backdrop-filter: blur(18px); }
[data-plugin="fuzzy.finder"] .fuzzy-input { display: block; width: 100%; min-width: 0; border: 0; border-radius: inherit; padding: .75rem .9rem; background: transparent; font-size: .95rem; }
[data-plugin="fuzzy.finder"] .fuzzy-input::-webkit-search-cancel-button { display: none; }
[data-plugin="fuzzy.finder"] .fuzzy-results-surface { padding: .2rem; max-height: min(21rem, 45vh); overflow-y: auto; overscroll-behavior: contain; }
[data-plugin="fuzzy.finder"] .fuzzy-results { list-style: none; padding: 0; margin: 0; }
[data-plugin="fuzzy.finder"] .fuzzy-results:empty { display: none; }
[data-plugin="fuzzy.finder"] .fuzzy-result { display: flex; align-items: center; width: 100%; min-width: 0; gap: .65rem; border: 0; border-radius: .4rem; padding: .38rem .6rem; color: inherit; background: transparent; text-align: left; text-decoration: none; cursor: pointer; font: inherit; }
[data-plugin="fuzzy.finder"] .fuzzy-results [aria-selected="true"] .fuzzy-result,
[data-plugin="fuzzy.finder"] .fuzzy-result:hover,
[data-plugin="fuzzy.finder"] .fuzzy-result:focus-visible { background: rgba(255,255,255,.1); }
[data-plugin="fuzzy.finder"] .fuzzy-result-main { display: flex; align-items: baseline; flex: 1; gap: .6rem; min-width: 0; }
[data-plugin="fuzzy.finder"] .fuzzy-result-title { flex: 0 1 auto; min-width: 0; font-size: .84rem; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-plugin="fuzzy.finder"] .fuzzy-result-description { flex: 1; min-width: 0; color: var(--muted); font-size: .72rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-plugin="fuzzy.finder"] .fuzzy-result-provider { flex: 0 1 auto; max-width: 32%; color: var(--muted); font-size: .65rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-plugin="fuzzy.finder"] .fuzzy-status { margin: 0; padding: .4rem .6rem; font-size: .75rem; overflow-wrap: anywhere; }
@media (max-width: 420px) {
  [data-plugin="fuzzy.finder"] .fuzzy-result-description { display: none; }
}
</style>
