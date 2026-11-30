<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watchEffect } from 'vue'
import type { Json, PluginContext, QueryResult, SafeConnection, ViewContext } from '../../../src/plugins/sdk'
import { isActiveStatus, isPipelineSourceId, parsePipelineCatalog, pipelineSourceKinds, type Pipeline, type PipelineCatalog, type PipelineKind, type PipelineSourceId } from '../shared/pipelines'
import PipelineEntry from './PipelineEntry.vue'
import { favouriteKey, moveFavourite, projectKey, readPreferences, type Favourite, type PipelinePreferences, type PipelineSection } from './favourites'
import { formatTime } from './status'
import { visibleNotices } from './notices'

const props = defineProps<{ context: PluginContext; view: ViewContext }>()
type PipelineConnection = SafeConnection & { sourceId: PipelineSourceId }
type SourceFilter = 'all' | PipelineKind
interface ConnectionState { loading: boolean; result?: QueryResult; catalog?: PipelineCatalog; error?: string }
interface PipelineRow { key: string; pipeline: Pipeline; connection: PipelineConnection; kind: PipelineKind; stale: boolean }
interface ProjectGroup { key: string; name: string; newest: number; rows: PipelineRow[] }
function selectedConnections(): PipelineConnection[] { return props.context.connections.list().filter((connection): connection is PipelineConnection => isPipelineSourceId(connection.sourceId)) }
const connections = ref(selectedConnections())
const states = ref<Record<string, ConnectionState>>({})
const filter = ref<SourceFilter>('all')
const runningOnly = ref(false)
const search = ref('')
const preferences = ref<PipelinePreferences>({ version: 1, favourites: [] })
const preferencesError = ref('')
const preferencesBlocked = ref(false)
const arranging = ref(false)
const announcement = ref('')
const refreshEpoch = ref(0)
const observedAt = ref(Date.now())
const content = ref<HTMLElement>()
const favouritesToggle = ref<HTMLButtonElement>()
const pipelinesToggle = ref<HTMLButtonElement>()
const favouritesBody = ref<HTMLElement>()
const pipelinesBody = ref<HTMLElement>()
const sectionId = useId()
let generation = 0
let controller: AbortController | undefined
const connected = computed(() => connections.value.filter(connection => connection.status === 'connected'))
const loading = computed(() => Object.values(states.value).some(state => state.loading))
const filters = computed(() => ([{ value: 'all', label: 'All' }, { value: 'github', label: 'GitHub' }, { value: 'azure', label: 'Azure DevOps' }] as { value: SourceFilter; label: string }[]).filter(option => option.value === 'all' || connections.value.some(connection => pipelineSourceKinds[connection.sourceId] === option.value)))
const visibleConnections = computed(() => connections.value.filter(connection => filter.value === 'all' || pipelineSourceKinds[connection.sourceId] === filter.value))
const allRows = computed<PipelineRow[]>(() => connections.value.flatMap(connection => connection.status === 'connected' && states.value[connection.id]?.catalog ? states.value[connection.id]!.catalog!.pipelines.map(pipeline => ({
  key: favouriteKey(connection.id, pipeline.id), pipeline, connection, kind: pipelineSourceKinds[connection.sourceId],
  stale: states.value[connection.id]!.result?.status !== 'fresh' || Boolean(states.value[connection.id]!.error),
})) : []))
function matches(row: PipelineRow): boolean {
  const term = search.value.trim().toLocaleLowerCase()
  return (filter.value === 'all' || row.kind === filter.value) && (!runningOnly.value || row.pipeline.runs.some(run => isActiveStatus(run.status))) && (!term || [row.pipeline.name, row.pipeline.group, row.connection.name, ...row.pipeline.runs.map(run => run.branch ?? '')].some(value => value.toLocaleLowerCase().includes(term)))
}
function newest(pipeline: Pipeline): number { return Math.max(0, ...pipeline.runs.map(run => Date.parse(run.updatedAt ?? run.finishedAt ?? run.startedAt ?? '') || 0)) }
const favouriteKeys = computed(() => new Set(preferences.value.favourites.map(item => favouriteKey(item.connectionId, item.pipeline.id))))
const favouriteRows = computed<PipelineRow[]>(() => {
  const live = new Map(allRows.value.map(row => [row.key, row]))
  return preferences.value.favourites.flatMap(item => {
    const connection = connections.value.find(candidate => candidate.id === item.connectionId && candidate.sourceId === item.sourceId && candidate.status === 'connected')
    if (!connection) return []
    const key = favouriteKey(item.connectionId, item.pipeline.id)
    const row = live.get(key) ?? (connection.revision === item.connectionRevision ? { key, pipeline: item.pipeline, connection, kind: pipelineSourceKinds[connection.sourceId], stale: true } : undefined)
    return row && matches(row) ? [row] : []
  })
})
const projects = computed<ProjectGroup[]>(() => {
  const groups = new Map<string, ProjectGroup>()
  for (const row of allRows.value) {
    if (favouriteKeys.value.has(row.key) || !matches(row)) continue
    const key = projectKey(row.connection.id, row.pipeline.scope)
    let group = groups.get(key)
    if (!group) {
      group = { key, name: row.pipeline.group, newest: 0, rows: [] }
      groups.set(key, group)
    }
    group.rows.push(row)
    group.newest = Math.max(group.newest, newest(row.pipeline))
  }
  for (const group of groups.values()) group.rows.sort((left, right) => newest(right.pipeline) - newest(left.pipeline) || left.pipeline.name.localeCompare(right.pipeline.name) || left.key.localeCompare(right.key))
  return [...groups.values()].sort((left, right) => right.newest - left.newest || left.name.localeCompare(right.name) || left.key.localeCompare(right.key))
})
const notices = computed(() => visibleConnections.value.flatMap(connection => {
  const catalog = states.value[connection.id]?.catalog
  return catalog ? visibleNotices(catalog.notices, catalog.kind).map(notice => ({ key: JSON.stringify([connection.id, notice]), connectionName: connection.name, text: notice })) : []
}))
const visibleLoading = computed(() => visibleConnections.value.some(connection => states.value[connection.id]?.loading))

function applyPreferences(next: PipelinePreferences) {
  const active = content.value?.ownerDocument.activeElement
  let target = next.collapsed?.favourites && active && favouritesBody.value?.contains(active) ? favouritesToggle.value : next.collapsed?.pipelines && active && pipelinesBody.value?.contains(active) ? pipelinesToggle.value : undefined
  if (!target && active) {
    const project = Array.from(content.value?.querySelectorAll<HTMLElement>('[data-project-key]') ?? []).find(element => next.collapsedProjects?.includes(element.dataset.projectKey ?? '') && element.querySelector('.pa-project-body')?.contains(active))
    target = project?.querySelector<HTMLButtonElement>('.pa-project-toggle') ?? undefined
  }
  preferences.value = next
  if (next.collapsed?.favourites) arranging.value = false
  if (target) void nextTick(() => target.focus({ preventScroll: true }))
}
function readSaved() {
  try {
    applyPreferences(readPreferences(props.context.storage.read<Json>({ version: 1, favourites: [] })))
    preferencesError.value = ''; preferencesBlocked.value = false
  } catch {
    preferencesError.value = 'Your saved pipeline preferences could not be read. They have been retained; favourite and collapse controls are unavailable.'
    preferencesBlocked.value = true
  }
}
readSaved()
const unsubscribeStorage = props.context.storage.subscribe(readSaved)
function save(update: (current: PipelinePreferences) => PipelinePreferences): boolean {
  let supported = false
  try {
    const current = readPreferences(props.context.storage.read<Json>({ version: 1, favourites: [] }))
    supported = true
    const next = update(current)
    props.context.storage.write(JSON.parse(JSON.stringify(next)) as Json)
    applyPreferences(next)
    preferencesError.value = ''; preferencesBlocked.value = false
    return true
  } catch {
    preferencesError.value = 'Your pipeline preferences could not be saved. Your previous data has been retained.'
    preferencesBlocked.value = !supported
    return false
  }
}
function saveFavourites(update: (current: Favourite[]) => Favourite[]): boolean { return save(current => ({ ...current, favourites: update(current.favourites) })) }
function toggleSection(section: PipelineSection) { save(current => ({ ...current, collapsed: { favourites: current.collapsed?.favourites ?? false, pipelines: current.collapsed?.pipelines ?? false, [section]: !current.collapsed?.[section] } })) }
function isProjectCollapsed(key: string): boolean { return preferences.value.collapsedProjects?.includes(key) ?? false }
function toggleProject(key: string) { save(current => ({ ...current, collapsedProjects: current.collapsedProjects?.includes(key) ? current.collapsedProjects.filter(project => project !== key) : [...current.collapsedProjects ?? [], key] })) }
async function toggleFavourite(row: PipelineRow) {
  const added = !favouriteKeys.value.has(row.key)
  if (!saveFavourites(current => current.some(item => favouriteKey(item.connectionId, item.pipeline.id) === row.key) ? current.filter(item => favouriteKey(item.connectionId, item.pipeline.id) !== row.key) : [...current, { connectionId: row.connection.id, sourceId: row.connection.sourceId, connectionRevision: row.connection.revision, pipeline: row.pipeline }])) return
  announcement.value = `${row.pipeline.name} ${added ? 'added to' : 'removed from'} favourites.`
  await nextTick()
  if (added ? preferences.value.collapsed?.favourites : preferences.value.collapsed?.pipelines) {
    (added ? favouritesToggle.value : pipelinesToggle.value)?.focus({ preventScroll: true })
  } else if (!added && isProjectCollapsed(projectKey(row.connection.id, row.pipeline.scope))) {
    Array.from(content.value?.querySelectorAll<HTMLElement>('[data-project-key]') ?? []).find(element => element.dataset.projectKey === projectKey(row.connection.id, row.pipeline.scope))?.querySelector<HTMLButtonElement>('.pa-project-toggle')?.focus({ preventScroll: true })
  } else {
    Array.from(content.value?.querySelectorAll<HTMLElement>('[data-pipeline-key]') ?? []).find(element => element.dataset.pipelineKey === row.key)?.querySelector<HTMLButtonElement>('.pa-favourite')?.focus({ preventScroll: true })
  }
}
async function moveBy(row: PipelineRow, offset: number) {
  const target = favouriteRows.value[favouriteRows.value.findIndex(item => item.key === row.key) + offset]
  if (!target || !saveFavourites(current => moveFavourite(current, row.key, target.key))) return
  announcement.value = `${row.pipeline.name} moved ${offset < 0 ? 'up' : 'down'}.`
  await nextTick()
  const controls = Array.from(content.value?.querySelectorAll<HTMLElement>('[data-pipeline-key]') ?? []).find(element => element.dataset.pipelineKey === row.key)?.querySelector('.pa-order-controls')
  if (content.value?.ownerDocument.activeElement instanceof HTMLButtonElement && (content.value.ownerDocument.activeElement as HTMLButtonElement).disabled) controls?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
}
function accept(connection: PipelineConnection, result: QueryResult) {
  observedAt.value = Date.now()
  const previous = states.value[connection.id]
  let catalog = previous?.catalog
  let error = result.error
  if (result.data !== undefined) {
    try {
      const parsed = parsePipelineCatalog(result.data)
      if (parsed.kind !== pipelineSourceKinds[connection.sourceId]) throw new Error()
      catalog = parsed
    } catch { error = 'This connection returned an unsupported pipeline format. Refresh to try again.' }
  } else if (!error) error = 'This connection returned no pipeline data. Refresh to try again.'
  states.value[connection.id] = { loading: previous?.loading ?? false, result, catalog, error }
}
async function load(refresh = false) {
  if (props.view.signal.aborted || props.context.signal.aborted) return
  controller?.abort(); controller = new AbortController()
  const signal = AbortSignal.any([props.view.signal, props.context.signal, controller.signal])
  const run = ++generation
  if (refresh) refreshEpoch.value++
  const selected = [...connected.value]
  for (const connection of selected) states.value[connection.id] = { ...states.value[connection.id], loading: true }
  await Promise.all(selected.map(async connection => {
    try {
      const result = await props.context.query(connection.id, 'pipelines', { kind: 'catalog' }, { signal, refresh, seenAt: states.value[connection.id]?.result?.fetchedAt, onStale: stale => { if (!signal.aborted && run === generation) accept(connection, stale) } })
      if (!signal.aborted && run === generation) accept(connection, result)
    } catch {
      if (!signal.aborted && run === generation) states.value[connection.id] = { ...states.value[connection.id], loading: false, error: 'This connection could not be read. Refresh to try again.' }
    } finally { if (!signal.aborted && run === generation && states.value[connection.id]) states.value[connection.id]!.loading = false }
  }))
}
const unsubscribe = props.context.connections.subscribe(() => {
  const next = selectedConnections()
  for (const id of Object.keys(states.value)) {
    const old = connections.value.find(connection => connection.id === id)
    const replacement = next.find(connection => connection.id === id)
    if (!replacement || replacement.status !== 'connected' || old?.revision !== replacement.revision || old.sourceId !== replacement.sourceId) delete states.value[id]
  }
  connections.value = next
  if (filter.value !== 'all' && !next.some(connection => pipelineSourceKinds[connection.sourceId] === filter.value)) filter.value = 'all'
  void load()
})
watchEffect(() => props.view.setPanelActions?.([{ id: 'refresh', label: loading.value ? 'Refreshing pipelines' : 'Refresh pipelines', icon: 'refresh', disabled: loading.value || !connected.value.length, onClick: () => load(true) }]))
onBeforeUnmount(() => { generation++; controller?.abort(); unsubscribe(); unsubscribeStorage(); props.view.setPanelActions?.([]) })
void load()
</script>

<template>
  <div ref="content" class="pa-content fp-stack">
    <p class="pa-visually-hidden" role="status" aria-live="polite">{{ announcement }}</p>
    <p v-if="preferencesError" class="pa-error" role="alert">{{ preferencesError }}</p>
    <div class="pa-toolbar">
      <div class="pa-filters" role="group" aria-label="Pipeline source"><button v-for="option in filters" :key="option.value" type="button" :aria-pressed="filter === option.value" @click="filter = option.value">{{ option.label }}</button></div>
      <button v-if="!view.setPanelActions" class="fp-button pa-refresh" type="button" :disabled="loading || !connected.length" aria-label="Refresh pipelines" @click="load(true)">{{ loading ? 'Refreshing…' : 'Refresh' }}</button>
    </div>
    <div class="pa-search-row"><label class="fp-label pa-search"><span class="pa-visually-hidden">Search pipelines</span><input v-model="search" class="fp-input" type="search" placeholder="Find a pipeline…" maxlength="200" /></label><button class="pa-active-filter" type="button" :aria-pressed="runningOnly" @click="runningOnly = !runningOnly">Active only</button></div>
    <p class="pa-check-note fp-muted">Status updates when opened or refreshed.</p>
    <div v-if="!connections.length" class="pa-empty"><h3>Your builds, close at hand</h3><p>Create a GitHub or Azure DevOps connection in Customize. For Pipelines, use all compatible connections or choose individual connections. Existing repository connections can be shared.</p></div>
    <template v-else>
      <div class="pa-connections" aria-live="polite"><div v-for="connection in visibleConnections" :key="connection.id">
        <div v-if="connection.status !== 'connected' || states[connection.id]?.error" class="pa-error"><strong>{{ connection.name }}</strong><p v-if="connection.status === 'unavailable'">The data source is unavailable. Install it and reload Frogpond.</p><p v-else-if="connection.status === 'disconnected'">Reconnect in Customize to see pipelines.</p><p v-else>{{ states[connection.id]?.error }}</p><span v-if="states[connection.id]?.catalog" class="fp-muted">Showing the last available status.</span></div>
        <p v-else-if="states[connection.id]?.result?.fetchedAt" class="pa-checked fp-muted">{{ connection.name }} · Checked <time :datetime="new Date(states[connection.id]!.result!.fetchedAt!).toISOString()">{{ formatTime(new Date(states[connection.id]!.result!.fetchedAt!).toISOString()) }}</time><span v-if="states[connection.id]?.result?.status !== 'fresh'"> · Saved status</span></p>
      </div></div>
      <section class="pa-section" aria-label="Favourites"><div class="pa-section-heading"><h3><button ref="favouritesToggle" class="pa-section-toggle" type="button" :aria-expanded="!preferences.collapsed?.favourites" :aria-controls="`pa-favourites-${sectionId}`" :disabled="preferencesBlocked" @click="toggleSection('favourites')">{{ preferences.collapsed?.favourites ? '▸' : '▾' }} Favourites</button></h3><button v-if="!preferences.collapsed?.favourites && favouriteRows.length > 1" class="pa-arrange" type="button" :aria-pressed="arranging" :disabled="preferencesBlocked" @click="arranging = !arranging">{{ arranging ? 'Done' : 'Arrange' }}</button></div>
        <div v-show="!preferences.collapsed?.favourites" :id="`pa-favourites-${sectionId}`" ref="favouritesBody" class="pa-section-body"><ol v-if="favouriteRows.length" class="fp-list pa-pipelines pa-favourites" aria-label="Favourite pipelines"><li v-for="(row, index) in favouriteRows" :key="`${row.key}:${row.connection.revision}`" :data-pipeline-key="row.key"><PipelineEntry :context="context" :view="view" :connection="row.connection" :pipeline="row.pipeline" :favourite="true" :stale="row.stale" :favouriting-disabled="preferencesBlocked" :refresh-epoch="refreshEpoch" :observed-at="observedAt" @toggle-favourite="toggleFavourite(row)" /><div v-if="arranging" class="pa-order-controls" role="group" :aria-label="`Reorder ${row.pipeline.name}`"><button type="button" :disabled="index === 0 || preferencesBlocked" :aria-label="`Move ${row.pipeline.name} up`" @click="moveBy(row, -1)">Move up</button><button type="button" :disabled="index === favouriteRows.length - 1 || preferencesBlocked" :aria-label="`Move ${row.pipeline.name} down`" @click="moveBy(row, 1)">Move down</button></div></li></ol><p v-else class="pa-section-note fp-muted">{{ search.trim() || filter !== 'all' || runningOnly ? 'No favourites in this view.' : 'Star a pipeline to keep it here.' }}</p></div>
      </section>
      <section class="pa-section" aria-label="Pipelines">
        <h3 class="pa-section-heading"><button ref="pipelinesToggle" class="pa-section-toggle" type="button" :aria-expanded="!preferences.collapsed?.pipelines" :aria-controls="`pa-pipelines-${sectionId}`" :disabled="preferencesBlocked" @click="toggleSection('pipelines')">{{ preferences.collapsed?.pipelines ? '▸' : '▾' }} Pipelines</button></h3>
        <div v-show="!preferences.collapsed?.pipelines" :id="`pa-pipelines-${sectionId}`" ref="pipelinesBody" class="pa-section-body">
          <div v-if="projects.length" class="pa-projects pa-recent">
            <section v-for="project in projects" :key="project.key" class="pa-project" :aria-label="project.name" :data-project-key="project.key">
              <h4 class="pa-project-heading"><button class="pa-section-toggle pa-project-toggle" type="button" :aria-expanded="!isProjectCollapsed(project.key)" :aria-controls="`pa-project-${sectionId}-${encodeURIComponent(project.key)}`" :disabled="preferencesBlocked" @click="toggleProject(project.key)"><span aria-hidden="true">{{ isProjectCollapsed(project.key) ? '▸' : '▾' }}</span><span class="pa-project-name">{{ project.name }}</span></button></h4>
              <ul v-show="!isProjectCollapsed(project.key)" :id="`pa-project-${sectionId}-${encodeURIComponent(project.key)}`" class="fp-list pa-pipelines pa-project-body" :aria-label="`${project.name} pipelines`">
                <li v-for="row in project.rows" :key="`${row.key}:${row.connection.revision}`" :data-pipeline-key="row.key">
                  <PipelineEntry :context="context" :view="view" :connection="row.connection" :pipeline="row.pipeline" :favourite="false" :stale="row.stale" :favouriting-disabled="preferencesBlocked" :refresh-epoch="refreshEpoch" :observed-at="observedAt" @toggle-favourite="toggleFavourite(row)" />
                </li>
              </ul>
            </section>
          </div>
          <p v-else class="pa-section-note fp-muted" role="status">{{ visibleLoading ? 'Loading pipelines…' : search.trim() || filter !== 'all' || runningOnly ? 'No pipelines match this view.' : 'No other pipelines were reported by these connections.' }}</p>
        </div>
      </section>
      <details v-if="notices.length" class="pa-notices fp-muted"><summary>About these pipelines</summary><ul><li v-for="notice in notices" :key="notice.key">{{ notice.connectionName }}: {{ notice.text }}</li></ul></details>
    </template>
  </div>
</template>

<style>
[data-plugin="pipeline.activity"] .pa-content { gap: .75rem; min-width: 0; font-size: .8rem; line-height: 1.45; }
[data-plugin="pipeline.activity"] .pa-toolbar, [data-plugin="pipeline.activity"] .pa-search-row, [data-plugin="pipeline.activity"] .pa-entry-heading, [data-plugin="pipeline.activity"] .pa-run-heading, [data-plugin="pipeline.activity"] .pa-job-heading, [data-plugin="pipeline.activity"] .pa-section-heading { display: flex; align-items: center; justify-content: space-between; gap: .65rem; min-width: 0; }
[data-plugin="pipeline.activity"] .pa-filters { display: flex; flex-wrap: wrap; gap: .2rem; padding: .2rem; border: 1px solid var(--line); border-radius: .7rem; }
[data-plugin="pipeline.activity"] .pa-filters button, [data-plugin="pipeline.activity"] .pa-active-filter, [data-plugin="pipeline.activity"] .pa-arrange, [data-plugin="pipeline.activity"] .pa-order-controls button { padding: .4rem .65rem; background: transparent; border: 0; border-radius: .45rem; color: var(--muted); cursor: pointer; font: inherit; }
[data-plugin="pipeline.activity"] .pa-filters [aria-pressed="true"], [data-plugin="pipeline.activity"] .pa-active-filter[aria-pressed="true"] { color: inherit; background: rgb(255 255 255 / .13); }
[data-plugin="pipeline.activity"] .pa-search { flex: 1; min-width: 6rem; }
[data-plugin="pipeline.activity"] .pa-search input { width: 100%; }
[data-plugin="pipeline.activity"] .pa-active-filter { flex-shrink: 0; border: 1px solid var(--line); }
[data-plugin="pipeline.activity"] .pa-check-note, [data-plugin="pipeline.activity"] .pa-checked, [data-plugin="pipeline.activity"] .pa-section-note, [data-plugin="pipeline.activity"] .pa-no-runs { margin: 0; font-size: .76rem; line-height: 1.5; }
[data-plugin="pipeline.activity"] .pa-connections { display: grid; gap: .55rem; }
[data-plugin="pipeline.activity"] .pa-connections:empty { display: none; }
[data-plugin="pipeline.activity"] .pa-error { padding: .7rem; border: 1px solid rgb(255 190 150 / .28); border-radius: .6rem; color: #f7c9b1; line-height: 1.5; }
[data-plugin="pipeline.activity"] .pa-error p { margin: .2rem 0; }
[data-plugin="pipeline.activity"] .pa-empty { padding: 1.5rem .4rem; text-align: center; line-height: 1.6; }
[data-plugin="pipeline.activity"] .pa-empty h3 { font-size: 1rem; }
[data-plugin="pipeline.activity"] .pa-empty p { color: var(--muted); }
[data-plugin="pipeline.activity"] .pa-section-heading { margin: 0 0 .3rem; min-height: 1.5rem; }
[data-plugin="pipeline.activity"] .pa-section-heading h3 { margin: 0; font-size: inherit; }
[data-plugin="pipeline.activity"] .pa-section-toggle { min-height: 1.5rem; padding: .1rem 0; border: 0; border-radius: .25rem; background: transparent; color: inherit; font: inherit; font-size: .8rem; font-weight: 600; text-align: start; cursor: pointer; }
[data-plugin="pipeline.activity"] .pa-section-toggle:hover:not(:disabled) { color: white; }
[data-plugin="pipeline.activity"] .pa-section-body { min-width: 0; padding-inline-start: .65rem; }
[data-plugin="pipeline.activity"] .pa-projects { display: grid; gap: .65rem; min-width: 0; }
[data-plugin="pipeline.activity"] .pa-project { min-width: 0; }
[data-plugin="pipeline.activity"] .pa-project-heading { margin: 0; font-size: .75rem; font-weight: 600; overflow-wrap: anywhere; }
[data-plugin="pipeline.activity"] .pa-project-toggle { display: inline-flex; align-items: baseline; gap: .35rem; max-width: 100%; font-size: inherit; color: var(--muted); }
[data-plugin="pipeline.activity"] .pa-project-name { min-width: 0; overflow-wrap: anywhere; }
[data-plugin="pipeline.activity"] .pa-project .pa-project-body { min-width: 0; margin-top: .25rem; padding-inline-start: .6rem; }
[data-plugin="pipeline.activity"] .pa-pipelines { display: grid; gap: .35rem; margin: 0; padding: 0; }
[data-plugin="pipeline.activity"] .pa-entry { min-width: 0; padding: .45rem .55rem; border: 1px solid var(--line); border-radius: .5rem; background: rgb(255 255 255 / .02); }
[data-plugin="pipeline.activity"] .pa-entry-top { display: flex; align-items: baseline; justify-content: space-between; gap: .3rem .65rem; min-width: 0; }
[data-plugin="pipeline.activity"] .pa-entry-context { display: flex; flex: 1; flex-wrap: wrap; align-items: baseline; gap: .2rem .45rem; min-width: 0; }
[data-plugin="pipeline.activity"] .pa-group { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .68rem; }
[data-plugin="pipeline.activity"] .pa-entry-context .pa-branch { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 .3rem; border: 1px solid var(--line); border-radius: .25rem; color: var(--muted); font-size: .64rem; line-height: 1.4; }
[data-plugin="pipeline.activity"] .pa-entry-time { flex-shrink: 0; font-size: .64rem; white-space: nowrap; }
[data-plugin="pipeline.activity"] .pa-name { min-width: 0; font-size: .82rem; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
[data-plugin="pipeline.activity"] .pa-favourite { width: 1.5rem; height: 1.5rem; flex-shrink: 0; display: grid; place-items: center; padding: .2rem; background: transparent; border: 0; border-radius: .3rem; color: var(--muted); cursor: pointer; }
[data-plugin="pipeline.activity"] .pa-favourite:hover:not(:disabled), [data-plugin="pipeline.activity"] .pa-progress-toggle:hover { background: rgb(255 255 255 / .06); color: white; }
[data-plugin="pipeline.activity"] .pa-favourite[aria-pressed="true"] { color: #e6d097; }
[data-plugin="pipeline.activity"] .pa-favourite svg { width: 1rem; height: 1rem; }
[data-plugin="pipeline.activity"] .pa-stale { margin: .1rem 0 0; font-size: .7rem; }
[data-plugin="pipeline.activity"] .pa-run + .pa-run { padding-top: .25rem; margin-top: .25rem; border-top: 1px solid var(--line); }
[data-plugin="pipeline.activity"] .pa-run-heading { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: .4rem; }
[data-plugin="pipeline.activity"] .pa-run-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .72rem; color: var(--muted); }
[data-plugin="pipeline.activity"] .pa-job-heading { align-items: flex-start; }
[data-plugin="pipeline.activity"] .pa-job-heading strong { min-width: 0; overflow-wrap: anywhere; }
[data-plugin="pipeline.activity"] .pa-status { font-size: .7rem; line-height: 1.5; color: var(--muted); flex-shrink: 0; }
[data-plugin="pipeline.activity"] .pa-status--running { color: #91c5f4; }
[data-plugin="pipeline.activity"] .pa-status--queued, [data-plugin="pipeline.activity"] .pa-status--waiting, [data-plugin="pipeline.activity"] .pa-status--partial { color: #e6d097; }
[data-plugin="pipeline.activity"] .pa-status--succeeded { color: #a6d6af; }
[data-plugin="pipeline.activity"] .pa-status--failed { color: #efa99e; }
[data-plugin="pipeline.activity"] .pa-run-meta { display: flex; flex-wrap: wrap; gap: .25rem .7rem; margin-top: .3rem; font-size: .7rem; line-height: 1.5; }
[data-plugin="pipeline.activity"] .pa-branch { overflow-wrap: anywhere; }
[data-plugin="pipeline.activity"] .pa-progress-toggle { display: inline-flex; align-items: center; gap: .2rem; min-height: 1.5rem; padding: .15rem .2rem; border-radius: .25rem; font: inherit; font-size: .68rem; color: var(--muted); background: transparent; border: 0; text-align: left; white-space: nowrap; cursor: pointer; }
[data-plugin="pipeline.activity"] .pa-progress { padding-top: .4rem; font-size: .76rem; }
[data-plugin="pipeline.activity"] .pa-progress p { margin: .35rem 0; line-height: 1.5; }
[data-plugin="pipeline.activity"] .pa-stages { display: grid; gap: .35rem; padding: .5rem 0; }
[data-plugin="pipeline.activity"] .pa-stages li, [data-plugin="pipeline.activity"] .pa-steps li { display: flex; align-items: flex-start; justify-content: space-between; gap: .6rem; overflow-wrap: anywhere; }
[data-plugin="pipeline.activity"] .pa-stages strong { min-width: 0; }
[data-plugin="pipeline.activity"] .pa-jobs { display: grid; gap: .45rem; padding: .2rem 0; }
[data-plugin="pipeline.activity"] .pa-job { padding: .6rem; border: 1px solid var(--line); border-radius: .5rem; min-width: 0; }
[data-plugin="pipeline.activity"] .pa-job-progress { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem .65rem; color: var(--muted); font-size: .7rem; margin-top: .4rem; }
[data-plugin="pipeline.activity"] .pa-job-progress progress { flex: 1; min-width: 4rem; width: 6rem; height: .35rem; accent-color: #91c5f4; }
[data-plugin="pipeline.activity"] .pa-current-step { overflow-wrap: anywhere; }
[data-plugin="pipeline.activity"] .pa-steps { margin-top: .4rem; }
[data-plugin="pipeline.activity"] .pa-steps summary, [data-plugin="pipeline.activity"] .pa-notices summary { cursor: pointer; color: var(--muted); }
[data-plugin="pipeline.activity"] .pa-steps ol { display: grid; gap: .4rem; padding-top: .5rem; }
[data-plugin="pipeline.activity"] .pa-order-controls { display: flex; justify-content: flex-end; gap: .2rem; }
[data-plugin="pipeline.activity"] .pa-notices { font-size: .72rem; line-height: 1.6; }
[data-plugin="pipeline.activity"] .pa-notices ul { padding-left: 1rem; }
[data-plugin="pipeline.activity"] button:disabled { opacity: .45; cursor: default; }
[data-plugin="pipeline.activity"] button:focus-visible, [data-plugin="pipeline.activity"] summary:focus-visible, [data-plugin="pipeline.activity"] a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
[data-plugin="pipeline.activity"] .pa-visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
@media (max-width: 400px) { [data-plugin="pipeline.activity"] .pa-toolbar { align-items: stretch; flex-direction: column; } [data-plugin="pipeline.activity"] .pa-section-body { padding-inline-start: .45rem; } [data-plugin="pipeline.activity"] .pa-project .pa-project-body { padding-inline-start: .4rem; } [data-plugin="pipeline.activity"] .pa-job-heading { flex-wrap: wrap; } }
</style>
