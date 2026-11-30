<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId } from 'vue'
import type { Json, PluginContext, QueryResult, SafeConnection, ViewContext } from '../../../src/plugins/sdk'
import { isActivitySourceId, parseRepositoryActivity, repositorySourceKinds, type ActivityKind, type ActivityRepository, type ActivitySourceId, type RepositoryActivity } from '../shared/activity'
import RepositoryEntry from './RepositoryEntry.vue'
import { favouriteKey, moveFavourite, readPreferences, type Favourite, type RepositoryPreferences, type RepositorySection } from './favourites'

const props = defineProps<{ context: PluginContext; view: ViewContext }>()
type Filter = 'all' | ActivityKind
type RepositoryConnection = SafeConnection & { sourceId: ActivitySourceId }
interface ConnectionState {
  loading: boolean
  result?: QueryResult
  activity?: RepositoryActivity
  error?: string
}
interface RepositoryRow {
  key: string
  repository: ActivityRepository
  connection: RepositoryConnection
  kind: ActivityKind
  stale: boolean
}

function selectedConnections(): RepositoryConnection[] {
  return props.context.connections.list().filter((connection): connection is RepositoryConnection => isActivitySourceId(connection.sourceId))
}
const connections = ref(selectedConnections())
const states = ref<Record<string, ConnectionState>>({})
const filter = ref<Filter>('all')
const search = ref('')
const observedAt = ref(Date.now())
const preferences = ref<RepositoryPreferences>({ version: 1, favourites: [] })
const preferencesError = ref('')
const preferencesBlocked = ref(false)
const arranging = ref(false)
const draggedKey = ref<string>()
const dropKey = ref<string>()
const announcement = ref('')
const content = ref<HTMLElement>()
const favouritesToggle = ref<HTMLButtonElement>()
const recentToggle = ref<HTMLButtonElement>()
const favouritesBody = ref<HTMLElement>()
const recentBody = ref<HTMLElement>()
const sectionId = useId()
const sourceFilters: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'local', label: 'Local' },
  { value: 'github', label: 'GitHub' },
  { value: 'azure', label: 'Azure DevOps' },
]
const filters = computed(() => sourceFilters.filter(option => option.value === 'all' || connections.value.some(connection => connectionKind(connection) === option.value)))
let generation = 0
let controller: AbortController | undefined

function connectionKind(connection: RepositoryConnection): ActivityKind {
  return repositorySourceKinds[connection.sourceId]
}
const connected = computed(() => connections.value.filter(connection => connection.status === 'connected'))
const loading = computed(() => Object.values(states.value).some(state => state.loading))
const visibleConnections = computed(() => connections.value.filter(connection => filter.value === 'all' || connectionKind(connection) === filter.value))
const allRows = computed<RepositoryRow[]>(() => connections.value.flatMap(connection => {
  const state = states.value[connection.id]
  if (connection.status !== 'connected' || !state?.activity) return []
  return state.activity.repositories.map(repository => ({
    key: favouriteKey(connection.id, repository.id),
    repository,
    connection,
    kind: state.activity!.kind,
    stale: state.result?.status !== 'fresh' || Boolean(state.error),
  }))
}))
function matches(row: RepositoryRow) {
  const term = search.value.trim().toLocaleLowerCase()
  return (filter.value === 'all' || row.kind === filter.value) &&
    (!term || [row.repository.name, row.repository.fullName, row.connection.name].some(value => value.toLocaleLowerCase().includes(term)))
}
const favouriteKeys = computed(() => new Set(preferences.value.favourites.map(item => favouriteKey(item.connectionId, item.repository.id))))
const favouriteRows = computed<RepositoryRow[]>(() => {
  const live = new Map(allRows.value.map(row => [row.key, row]))
  return preferences.value.favourites.flatMap(item => {
    const connection = connections.value.find(value => value.id === item.connectionId && value.sourceId === item.sourceId && value.status === 'connected')
    if (!connection) return []
    const key = favouriteKey(item.connectionId, item.repository.id)
    const row = live.get(key) ?? (connection.revision === item.connectionRevision ? {
      key, repository: item.repository, connection, kind: connectionKind(connection), stale: true,
    } : undefined)
    return row && matches(row) ? [row] : []
  })
})
const rows = computed(() => allRows.value.filter(row => !favouriteKeys.value.has(row.key) && matches(row))
    .sort((left, right) => (Date.parse(right.repository.lastActivityAt ?? '') || 0) - (Date.parse(left.repository.lastActivityAt ?? '') || 0) ||
      left.repository.fullName.localeCompare(right.repository.fullName) || left.key.localeCompare(right.key)))
const hasVisibleLoading = computed(() => visibleConnections.value.some(connection => states.value[connection.id]?.loading))
const hasVisibleData = computed(() => visibleConnections.value.some(connection => states.value[connection.id]?.activity))
function applyPreferences(next: RepositoryPreferences) {
  const active = content.value?.ownerDocument.activeElement
  const focusTarget = next.collapsed?.favourites && active && favouritesBody.value?.contains(active) ? favouritesToggle.value
    : next.collapsed?.recent && active && recentBody.value?.contains(active) ? recentToggle.value : undefined
  preferences.value = next
  if (next.collapsed?.favourites) { arranging.value = false; endDrag() }
  if (focusTarget) void nextTick(() => focusTarget.focus({ preventScroll: true }))
}

function readSavedPreferences() {
  try {
    applyPreferences(readPreferences(props.context.storage.read<Json>({ version: 1, favourites: [] })))
    preferencesError.value = ''
    preferencesBlocked.value = false
  } catch {
    preferencesError.value = 'Your saved repository preferences could not be read. They have been retained; favouriting, arranging, and section controls are unavailable.'
    preferencesBlocked.value = true
  }
}
readSavedPreferences()
const unsubscribeStorage = props.context.storage.subscribe(readSavedPreferences)

function savePreferences(update: (current: RepositoryPreferences) => RepositoryPreferences): boolean {
  let supported = false
  try {
    const current = readPreferences(props.context.storage.read<Json>({ version: 1, favourites: [] }))
    supported = true
    const next = update(current)
    // Strip Vue proxies and keep the SDK boundary plain JSON.
    props.context.storage.write(JSON.parse(JSON.stringify(next)) as Json)
    applyPreferences(next)
    preferencesError.value = ''
    preferencesBlocked.value = false
    return true
  } catch {
    preferencesError.value = 'Your repository preferences could not be saved. Your previous preferences have been retained.'
    preferencesBlocked.value = !supported
    return false
  }
}

function saveFavourites(update: (current: Favourite[]) => Favourite[]): boolean {
  return savePreferences(current => ({ ...current, favourites: update(current.favourites) }))
}

function toggleSection(section: RepositorySection) {
  savePreferences(current => ({
    ...current,
    collapsed: {
      favourites: current.collapsed?.favourites ?? false,
      recent: current.collapsed?.recent ?? false,
      [section]: !current.collapsed?.[section],
    },
  }))
}

async function toggleFavourite(row: RepositoryRow) {
  const added = !favouriteKeys.value.has(row.key)
  const saved = saveFavourites(current => current.some(item => favouriteKey(item.connectionId, item.repository.id) === row.key)
    ? current.filter(item => favouriteKey(item.connectionId, item.repository.id) !== row.key)
    : [...current, {
      connectionId: row.connection.id, sourceId: row.connection.sourceId,
      connectionRevision: row.connection.revision, repository: row.repository,
    }])
  if (!saved) return
  announcement.value = `${row.repository.name} ${added ? 'added to' : 'removed from'} favourites.`
  await nextTick()
  if (added ? preferences.value.collapsed?.favourites : preferences.value.collapsed?.recent) {
    (added ? favouritesToggle.value : recentToggle.value)?.focus({ preventScroll: true })
    return
  }
  // The row moved between lists; keep keyboard focus on its star.
  const entry = Array.from(content.value?.querySelectorAll<HTMLElement>('[data-repository-key]') ?? [])
    .find(element => element.dataset.repositoryKey === row.key)
  entry?.querySelector<HTMLButtonElement>('.ra-favourite')?.focus({ preventScroll: true })
}

function move(row: RepositoryRow, target: RepositoryRow) {
  if (saveFavourites(current => moveFavourite(current, row.key, target.key))) {
    announcement.value = `${row.repository.name} moved ${favouriteRows.value.findIndex(item => item.key === row.key) < favouriteRows.value.findIndex(item => item.key === target.key) ? 'before' : 'after'} ${target.repository.name}.`
  }
}
async function moveBy(row: RepositoryRow, offset: number) {
  const focused = content.value?.ownerDocument.activeElement
  const index = favouriteRows.value.findIndex(item => item.key === row.key)
  const target = favouriteRows.value[index + offset]
  if (!target) return
  move(row, target)
  await nextTick()
  if (focused instanceof HTMLButtonElement && focused.disabled && content.value?.contains(focused)) {
    focused.closest('.ra-order-controls')?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }
}
function dragStart(event: DragEvent, row: RepositoryRow) {
  if (preferencesBlocked.value || preferences.value.collapsed?.favourites ||
      !favouriteRows.value.some(item => item.key === row.key) ||
      event.target instanceof Element && event.target.closest('button, input, select, textarea')) {
    event.preventDefault()
    return
  }
  draggedKey.value = row.key
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', row.key)
  }
}
function dragOver(event: DragEvent, row: RepositoryRow) {
  if (preferencesBlocked.value || !draggedKey.value || draggedKey.value === row.key ||
      !favouriteRows.value.some(item => item.key === draggedKey.value)) return
  event.preventDefault()
  dropKey.value = row.key
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
}
function endDrag() { draggedKey.value = undefined; dropKey.value = undefined }
function drop(event: DragEvent, target: RepositoryRow) {
  event.preventDefault()
  const row = favouriteRows.value.find(item => item.key === draggedKey.value)
  if (!preferencesBlocked.value && !preferences.value.collapsed?.favourites && row && row.key !== target.key) move(row, target)
  endDrag()
}

function acceptResult(connection: RepositoryConnection, result: QueryResult) {
  const previous = states.value[connection.id]
  let activity = previous?.activity
  let error = result.error
  if (result.data !== undefined) {
    try {
      const parsed = parseRepositoryActivity(result.data)
      if (parsed.kind !== connectionKind(connection)) throw new Error('Unexpected activity source.')
      activity = parsed
    } catch {
      error = 'This connection returned an unsupported repository data format. Refresh to try again.'
    }
  } else if (!error) {
    error = 'This connection returned no repository data. Refresh to try again.'
  }
  states.value[connection.id] = { loading: previous?.loading ?? false, result, activity, error }
}

async function load(refresh = false) {
  if (props.view.signal.aborted) return
  controller?.abort()
  controller = new AbortController()
  const signal = AbortSignal.any([props.view.signal, controller.signal])
  const run = ++generation
  observedAt.value = Date.now()
  const selected = [...connected.value]
  for (const connection of selected) states.value[connection.id] = { ...states.value[connection.id], loading: true }
  await Promise.all(selected.map(async connection => {
    try {
      const result = await props.context.query(connection.id, 'repository-activity', {}, {
        signal,
        refresh,
        seenAt: states.value[connection.id]?.result?.fetchedAt,
        onStale: stale => {
          if (!signal.aborted && run === generation) acceptResult(connection, stale)
        },
      })
      if (!signal.aborted && run === generation) acceptResult(connection, result)
    } catch {
      if (!signal.aborted && run === generation) {
        states.value[connection.id] = { ...states.value[connection.id], loading: false, error: 'This connection could not be read. Refresh to try again.' }
      }
    } finally {
      if (!signal.aborted && run === generation && states.value[connection.id]) states.value[connection.id]!.loading = false
    }
  }))
}

const unsubscribe = props.context.connections.subscribe(() => {
  const next = selectedConnections()
  for (const id of Object.keys(states.value)) {
    const current = connections.value.find(connection => connection.id === id)
    const replacement = next.find(connection => connection.id === id)
    if (!replacement || replacement.status !== 'connected' || current?.revision !== replacement.revision || current?.sourceId !== replacement.sourceId) delete states.value[id]
  }
  connections.value = next
  if (filter.value !== 'all' && !next.some(connection => connectionKind(connection) === filter.value)) filter.value = 'all'
  void load()
})
onBeforeUnmount(() => { controller?.abort(); unsubscribe(); unsubscribeStorage() })
void load()
</script>

<template>
  <div ref="content" class="ra-content fp-stack">
    <p class="ra-visually-hidden" role="status" aria-live="polite">{{ announcement }}</p>
    <p v-if="preferencesError" class="ra-connection-error" role="alert">{{ preferencesError }}</p>

    <div class="ra-toolbar">
      <div class="ra-filters" role="group" aria-label="Repository activity source">
        <button v-for="option in filters" :key="option.value" type="button" :aria-pressed="filter === option.value" @click="filter = option.value">{{ option.label }}</button>
      </div>
      <button class="fp-button ra-refresh" type="button" :disabled="loading || !connected.length" @click="load(true)">
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="M16.4 8A6.5 6.5 0 1 0 16 13M16.4 3.5V8h-4.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
        {{ loading ? 'Refreshing…' : '' }}
      </button>
    </div>

    <label class="ra-search fp-label">
      <span class="ra-visually-hidden">Search repositories</span>
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><circle cx="8.7" cy="8.7" r="5.2" stroke="currentColor" stroke-width="1.4" /><path d="m12.5 12.5 4 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" /></svg>
      <input v-model="search" class="fp-input" type="search" placeholder="Find a repository…" maxlength="200" />
    </label>

    <div v-if="!connections.length" class="ra-empty">
      <svg class="ra-empty-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M8 5h11a1 1 0 0 1 1 1v14H8a4 4 0 0 1-4-4V6a3 3 0 0 1 3-3h1v13H7a3 3 0 0 0 0 6h13" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" /><path d="M12 9h4m-4 4h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" /></svg>
      <h3>Your projects, close at hand</h3>
      <p>Create a Local repositories, GitHub repositories, or Azure DevOps connection in Customize. For Repositories, use all compatible connections or choose individual connections.</p>
    </div>

    <template v-else>
      <div v-if="visibleConnections.some(connection => connection.status !== 'connected' || states[connection.id]?.error)" class="ra-connections" aria-live="polite">
        <div v-for="connection in visibleConnections.filter(connection => connection.status !== 'connected' || states[connection.id]?.error)" :key="connection.id" class="ra-connection-error">
          <strong>{{ connection.name }}</strong>
          <p v-if="connection.status === 'unavailable'">The data source is unavailable. Install it and reload Frogpond.</p>
          <p v-else-if="connection.status === 'disconnected'">Reconnect in Customize to see this repository activity.</p>
          <p v-else>{{ states[connection.id]?.error }}</p>
          <span v-if="states[connection.id]?.activity" class="fp-muted">Showing the last available activity.</span>
        </div>
      </div>

      <section class="ra-section" aria-label="Favourites">
        <div class="ra-section-heading">
          <h3><button ref="favouritesToggle" class="ra-section-toggle" type="button" :aria-expanded="!preferences.collapsed?.favourites" :aria-controls="`ra-favourites-${sectionId}`" :disabled="preferencesBlocked" @click="toggleSection('favourites')"><svg aria-hidden="true" viewBox="0 0 16 16" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>Favourites</button></h3>
          <button v-if="!preferences.collapsed?.favourites && (favouriteRows.length > 1 || arranging)" class="ra-arrange" type="button" :aria-pressed="arranging" :disabled="preferencesBlocked" @click="arranging = !arranging">{{ arranging ? 'Done' : 'Arrange' }}</button>
        </div>
        <div :id="`ra-favourites-${sectionId}`" ref="favouritesBody" v-show="!preferences.collapsed?.favourites" class="ra-section-body">
          <p v-if="arranging && favouriteRows.length > 1" class="ra-section-note fp-muted">Drag to reorder, or use the move buttons.</p>
          <ol v-if="favouriteRows.length" class="ra-repositories ra-favourites fp-list" aria-label="Favourite repositories">
            <li v-for="(row, index) in favouriteRows" :key="row.key" class="ra-repository" :class="{ 'ra-repository--dragging': draggedKey === row.key, 'ra-repository--drop': dropKey === row.key }" :data-repository-key="row.key" :draggable="!preferencesBlocked && !preferences.collapsed?.favourites" @dragstart="dragStart($event, row)" @dragover="dragOver($event, row)" @dragleave="dropKey === row.key && (dropKey = undefined)" @drop="drop($event, row)" @dragend="endDrag">
              <RepositoryEntry :repository="row.repository" :kind="row.kind" :connection-name="row.connection.name" :observed-at="observedAt" :favourite="true" :stale="row.stale" :favouriting-disabled="preferencesBlocked" @toggle-favourite="toggleFavourite(row)" />
              <div v-if="arranging" class="ra-order-controls" role="group" :aria-label="`Reorder ${row.repository.name}`">
                <button type="button" :disabled="index === 0 || preferencesBlocked" :aria-label="`Move ${row.repository.name} up`" @click="moveBy(row, -1)">Move up</button>
                <button type="button" :disabled="index === favouriteRows.length - 1 || preferencesBlocked" :aria-label="`Move ${row.repository.name} down`" @click="moveBy(row, 1)">Move down</button>
              </div>
            </li>
          </ol>
          <p v-else class="ra-section-note fp-muted">{{ search.trim() || filter !== 'all' ? 'No favourites in this view.' : 'Star a repository to keep it here.' }}</p>
        </div>
      </section>

      <section class="ra-section" aria-label="Latest updated repositories">
        <div class="ra-section-heading">
          <h3><button ref="recentToggle" class="ra-section-toggle" type="button" :aria-expanded="!preferences.collapsed?.recent" :aria-controls="`ra-recent-${sectionId}`" :disabled="preferencesBlocked" @click="toggleSection('recent')"><svg aria-hidden="true" viewBox="0 0 16 16" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>Latest updated</button></h3>
          <span v-if="hasVisibleLoading" class="ra-section-note fp-muted" role="status">{{ hasVisibleData ? 'Refreshing…' : 'Reading…' }}</span>
        </div>
        <div :id="`ra-recent-${sectionId}`" ref="recentBody" v-show="!preferences.collapsed?.recent" class="ra-section-body">
          <ol v-if="rows.length" class="ra-repositories ra-recent fp-list" aria-label="Latest updated repositories">
            <li v-for="row in rows" :key="row.key" class="ra-repository" :data-repository-key="row.key">
              <RepositoryEntry :repository="row.repository" :kind="row.kind" :connection-name="row.connection.name" :observed-at="observedAt" :favourite="false" :stale="row.stale" :favouriting-disabled="preferencesBlocked" @toggle-favourite="toggleFavourite(row)" />
            </li>
          </ol>
          <p v-else-if="!hasVisibleLoading && hasVisibleData" class="ra-section-note fp-muted">{{ search.trim() ? 'No matching repositories.' : favouriteRows.length ? 'All repositories in this view are in favourites.' : 'No recent activity in this view.' }}</p>
        </div>
      </section>

      <details v-if="visibleConnections.some(connection => states[connection.id]?.activity?.notices.length)" class="ra-notices">
        <summary>About this activity</summary>
        <ul>
          <template v-for="connection in visibleConnections" :key="connection.id">
            <li v-for="(notice, index) in states[connection.id]?.activity?.notices ?? []" :key="`${connection.id}-${index}`"><span>{{ connection.name }}:</span> {{ notice }}</li>
          </template>
        </ul>
      </details>
    </template>
  </div>
</template>

<style>
[data-plugin="repository.activity"] .ra-content { gap: 14px; }
[data-plugin="repository.activity"] .ra-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
[data-plugin="repository.activity"] .ra-filters { display: inline-flex; flex-wrap: wrap; gap: 3px; padding: 3px; border: 1px solid var(--fp-line, var(--line)); border-radius: 10px; background: #0002; }
[data-plugin="repository.activity"] .ra-filters button { padding: 6px 13px; border: 0; border-radius: 7px; color: var(--fp-muted, var(--muted)); font-size: 12px; font-weight: 500; background: transparent; transition: color .15s, background .15s; }
[data-plugin="repository.activity"] .ra-filters button[aria-pressed="true"] { background: #ffffff14; color: inherit; box-shadow: 0 1px 5px #0001; }
[data-plugin="repository.activity"] .ra-filters button:hover { color: white; }
[data-plugin="repository.activity"] .ra-refresh { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 32px; }
[data-plugin="repository.activity"] .ra-refresh svg { width: 15px; height: 15px; }
[data-plugin="repository.activity"] .ra-refresh:disabled { opacity: .5; cursor: default; }
[data-plugin="repository.activity"] .ra-search { position: relative; }
[data-plugin="repository.activity"] .ra-search > svg { position: absolute; top: 12px; left: 11px; width: 17px; height: 17px; pointer-events: none; color: var(--fp-muted, var(--muted)); }
[data-plugin="repository.activity"] .ra-search .fp-input { padding: 10px 12px 10px 36px; border-radius: 10px; background: #ffffff05; font-size: 13px; border-color: var(--fp-line, var(--line)); }
[data-plugin="repository.activity"] .ra-search input::placeholder { color: var(--fp-muted, var(--muted)); }
[data-plugin="repository.activity"] .ra-visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
[data-plugin="repository.activity"] .ra-section { display: grid; gap: 7px; min-width: 0; }
[data-plugin="repository.activity"] .ra-section-heading { display: flex; align-items: center; justify-content: space-between; min-height: 24px; gap: 10px; }
[data-plugin="repository.activity"] .ra-section-heading h3 { margin: 0; color: inherit; font-size: 12px; font-weight: 550; }
[data-plugin="repository.activity"] .ra-section-toggle { display: inline-flex; align-items: center; gap: 5px; min-height: 24px; padding: 0 3px 0 0; border: 0; border-radius: 4px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
[data-plugin="repository.activity"] .ra-section-toggle:hover { color: white; }
[data-plugin="repository.activity"] .ra-section-toggle svg { width: 12px; height: 12px; }
[data-plugin="repository.activity"] .ra-section-toggle[aria-expanded="false"] svg { transform: rotate(-90deg); }
[data-plugin="repository.activity"] .ra-section-toggle:disabled { opacity: .4; cursor: default; }
[data-plugin="repository.activity"] .ra-section-body { display: grid; gap: 7px; min-width: 0; }
[data-plugin="repository.activity"] .ra-section-note { margin: 0; font-size: 11px; line-height: 1.6; }
[data-plugin="repository.activity"] .ra-arrange { padding: 4px 6px; border: 0; border-radius: 5px; background: transparent; color: var(--fp-muted, var(--muted)); font-size: 11px; }
[data-plugin="repository.activity"] .ra-arrange:hover { background: #ffffff0d; color: white; }
[data-plugin="repository.activity"] .ra-repositories { gap: 4px; }
[data-plugin="repository.activity"] .ra-repository { min-width: 0; padding: 8px 9px; border: 1px solid var(--fp-line, var(--line)); border-radius: 8px; background: #ffffff05; }
[data-plugin="repository.activity"] .ra-repository--dragging { opacity: .45; }
[data-plugin="repository.activity"] .ra-repository--drop { border-color: var(--fp-accent, var(--accent)); background: #ffffff12; }
[data-plugin="repository.activity"] .ra-order-controls { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; border-top: 1px solid #ffffff0c; padding-top: 5px; }
[data-plugin="repository.activity"] .ra-order-controls button { padding: 4px 6px; border: 0; border-radius: 5px; background: #ffffff09; color: inherit; font-size: 10px; }
[data-plugin="repository.activity"] .ra-order-controls button:disabled, [data-plugin="repository.activity"] .ra-arrange:disabled { opacity: .4; cursor: default; }
[data-plugin="repository.activity"] .ra-empty { padding: 22px 10px; text-align: center; }
[data-plugin="repository.activity"] .ra-empty h3 { color: inherit; font-size: 14px; font-weight: 500; margin: 12px 0 6px; }
[data-plugin="repository.activity"] .ra-empty p { max-width: 310px; margin: auto; color: var(--fp-muted, var(--muted)); font-size: 12px; line-height: 1.8; }
[data-plugin="repository.activity"] .ra-empty-icon { width: 32px; height: 32px; color: var(--fp-muted, var(--muted)); }
[data-plugin="repository.activity"] .ra-connections { display: grid; gap: 9px; }
[data-plugin="repository.activity"] .ra-connection-error { padding: 11px 12px; border: 1px solid #e6c29928; border-radius: 9px; background: #d9a86708; color: #e5c9a8; font-size: 11px; line-height: 1.7; }
[data-plugin="repository.activity"] .ra-connection-error strong { font-weight: 500; }
[data-plugin="repository.activity"] .ra-connection-error p { margin: 3px 0 0; }
[data-plugin="repository.activity"] .ra-notices { padding-top: 1px; color: var(--fp-muted, var(--muted)); font-size: 10px; line-height: 1.8; }
[data-plugin="repository.activity"] .ra-notices summary { cursor: pointer; color: inherit; }
[data-plugin="repository.activity"] .ra-notices ul { margin: 8px 0 0; padding-left: 17px; display: grid; gap: 6px; }
[data-plugin="repository.activity"] .ra-notices li > span { color: inherit; }
[data-plugin="repository.activity"] button:focus-visible, [data-plugin="repository.activity"] input:focus-visible, [data-plugin="repository.activity"] a:focus-visible, [data-plugin="repository.activity"] summary:focus-visible { outline: 2px solid var(--fp-accent, var(--accent)); outline-offset: 3px; }
@media (max-width: 380px) {
  [data-plugin="repository.activity"] .ra-filters button { padding-inline: 10px; }
}
@media (prefers-reduced-motion: reduce) {
  [data-plugin="repository.activity"] .ra-filters button { transition: none; }
}
</style>
