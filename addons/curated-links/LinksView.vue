<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { Json, PluginContext, ViewContext } from '../../src/plugins/sdk'
import { emptyCollection, listChoices, moveEntry, orderedEntries, readCollection, removeLink, removeList, saveLink, saveList, setFavourite, type EntryPlacement, type LinkCollection, type LinkItem, type LinkList, type MoveEntry } from './model'
import { pageDetailsAccess, readPageDetails, requestPageDetailsAccess, type PageDetails, type PageDetailsAccess } from './browser'
import LinkEntry from './LinkEntry.vue'
import InlineCreateRow from './InlineCreateRow.vue'
import InlineEditRow from './InlineEditRow.vue'
import { useLinkDrag } from './useLinkDrag'

const props = defineProps<{ context: PluginContext; view: ViewContext }>()
const hasPanelActions = props.view.kind === 'panel' && !!props.view.setPanelActions
const collection = ref<LinkCollection>(emptyCollection())
const blocked = ref(false)
const error = ref('')
const managing = ref(false)
const editor = ref<'link' | 'list' | null>(null)
const editingId = ref<string | null>(null)
const name = ref('')
const url = ref('')
const parentId = ref('')
let originalParentId: string | null = null
const editError = ref('')
const toolbar = ref<HTMLElement>()
const content = ref<HTMLElement>()
// undefined means closed; null is the Quick links destination.
const inlineListId = ref<string | null>()
const inlineKind = ref<'choose' | 'link' | 'list'>('choose')
const inlineError = ref('')
const inlineText = ref('')
const inlineListName = ref('Quick links')
let inlineTrigger: HTMLElement | null = null
const access = ref<PageDetailsAccess>('unavailable')
const details = shallowRef(new Map<string, PageDetails>())
const detailsError = ref('')
const loading = ref(false)
let active = true
let detailsController: AbortController | undefined
const moveStatus = ref('')
const canDrag = computed(() => !blocked.value && !editor.value && inlineListId.value === undefined && active && !props.view.signal.aborted)
const { dragged, hovered, insertion, start: startDrag, over: dragOver, overEntry, leave: dragLeave, drop, dropEntry, end: endDrag, keydown: dragKeydown } = useLinkDrag(collection, canDrag, (entry, destination, placement) => {
  move(entry, destination, placement)
})
function move(entry: MoveEntry, destination: string | null, placement?: EntryPlacement) {
  if (!commit(current => moveEntry(current, entry, destination, placement))) return
  reportMove(entry, destination)
}
function reportMove(entry: MoveEntry, destination: string | null) {
  const label = entry.kind === 'link'
    ? collection.value.links.find(link => link.id === entry.id)?.name || collection.value.links.find(link => link.id === entry.id)?.url
    : collection.value.lists.find(list => list.id === entry.id)?.name
  const siblings = orderedEntries(collection.value, destination)
  moveStatus.value = `${label} moved to position ${siblings.findIndex(item => item.id === entry.id) + 1} of ${siblings.length} in ${destination === null ? 'top level' : listPaths.value.get(destination)}.`
  focusItem(entry.kind, entry.id, destination)
}
function reorderKey(event: KeyboardEvent, entry: MoveEntry) {
  if (!canDrag.value || event.isComposing || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
  event.preventDefault()
  event.stopPropagation()
  endDrag()
  let destination: string | null = null
  if (!commit(current => {
    const source = entry.kind === 'link' ? current.links.find(link => link.id === entry.id) : current.lists.find(list => list.id === entry.id)
    if (!source) throw new Error(`This ${entry.kind} was removed in another tab. Choose another entry to move.`)
    destination = 'listId' in source ? source.listId : source.parentId
    const siblings = orderedEntries(current, destination)
    const index = siblings.findIndex(item => item.id === entry.id)
    const neighbour = siblings[index + (event.key === 'ArrowUp' ? -1 : 1)]
    return neighbour ? moveEntry(current, entry, destination, { id: neighbour.id, position: event.key === 'ArrowUp' ? 'before' : 'after' }) : current
  })) return
  reportMove(entry, destination)
}

function message(cause: unknown) {
  return cause instanceof Error ? cause.message : 'Your changes could not be saved. Try again.'
}
function readSaved() {
  return readCollection(props.context.storage.read<Json>(emptyCollection()))
}
function receive() {
  try {
    collection.value = readSaved()
    blocked.value = false
    error.value = ''
  } catch (cause) {
    blocked.value = true
    error.value = message(cause)
    details.value = new Map()
    detailsController?.abort()
  }
}
receive()
const unsubscribe = props.context.storage.subscribe(receive)

function commit(change: (current: LinkCollection) => LinkCollection, reportFailure = (value: string) => { error.value = value }): boolean {
  if (!active || props.view.signal.aborted) return false
  try {
    // Re-read before a user action so an open editor preserves unrelated changes from another tab.
    const current = readSaved()
    const next = change(current)
    if (next !== current) props.context.storage.write(next)
    collection.value = next
    blocked.value = false
    error.value = ''
    return true
  } catch (cause) {
    reportFailure(message(cause))
    return false
  }
}

const choices = computed(() => listChoices(collection.value, editor.value === 'list' ? editingId.value ?? undefined : undefined))
const listPaths = computed(() => new Map(listChoices(collection.value).map(choice => [choice.id, choice.label])))
const quickLinks = computed(() => collection.value.links.filter(link => link.listId === null))
const favouriteIds = computed(() => new Set(collection.value.favouriteIds))
function toggleFavourite(id: string) {
  commit(current => setFavourite(current, id, !current.favouriteIds.includes(id)))
}
const inlineOrphan = computed(() => inlineListId.value != null && !collection.value.lists.some(list => list.id === inlineListId.value))
const inlineLabel = computed(() => inlineKind.value === 'choose' ? `Add to ${inlineListName.value}`
  : inlineKind.value === 'list' && inlineListId.value === null ? 'New list at top level'
    : `New ${inlineKind.value} in ${inlineListId.value === null ? 'Quick links' : inlineListName.value}`)
type Row = { kind: 'list'; list: LinkList; depth: number } | { kind: 'link'; link: LinkItem; depth: number } | { kind: 'editor'; listId: string; depth: number }
const rows = computed<Row[]>(() => {
  const lists = new Map(collection.value.lists.map(list => [list.id, list]))
  const links = new Map(collection.value.links.map(link => [link.id, link]))
  const children = new Map<string | null, Row[]>()
  for (const id of collection.value.entryOrder) {
    const list = lists.get(id)
    const link = links.get(id)
    const parent = list ? list.parentId : link!.listId
    const siblings = children.get(parent) ?? []
    siblings.push(list ? { kind: 'list', list, depth: 0 } : { kind: 'link', link: link!, depth: 0 })
    children.set(parent, siblings)
  }
  const pending = [...(children.get(null) ?? [])].reverse()
  const result: Row[] = []
  while (pending.length) {
    const row = pending.pop()!
    result.push(row)
    if (row.kind !== 'list' || row.list.collapsed) continue
    const nested: Row[] = [
      ...(inlineListId.value === row.list.id ? [{ kind: 'editor' as const, listId: row.list.id, depth: row.depth + 1 }] : []),
      ...(children.get(row.list.id) ?? []).map(child => ({ ...child, depth: row.depth + 1 })),
    ]
    pending.push(...nested.reverse())
  }
  return result
})
const insertionMarker = computed(() => {
  const target = insertion.value
  if (!target) return
  let index = rows.value.findIndex(row => row.kind === 'link' ? row.link.id === target.id : row.kind === 'list' && row.list.id === target.id)
  if (index < 0) return
  const depth = rows.value[index]!.depth
  if (target.position === 'after') {
    while (index + 1 < rows.value.length && rows.value[index + 1]!.depth > depth) index++
  }
  return { index, position: target.position, indent: `${Math.min(depth, 6) * 14}px` }
})

const editOrphan = computed(() => editor.value === 'link'
  ? !quickLinks.value.some(link => link.id === editingId.value) && !rows.value.some(row => row.kind === 'link' && row.link.id === editingId.value)
  : editor.value === 'list' && !rows.value.some(row => row.kind === 'list' && row.list.id === editingId.value))
function focusItem(kind: 'link' | 'list', id: string, fallbackId: string | null) {
  void nextTick(() => {
    const link = kind === 'link' ? [...(content.value?.querySelectorAll<HTMLElement>('[data-link-id]') ?? [])].find(element => element.dataset.linkId === id) : undefined
    const lists = [...(content.value?.querySelectorAll<HTMLButtonElement>('[data-list-id]') ?? [])]
    let target: HTMLElement | undefined | null = link?.querySelector('a') ?? lists.find(element => element.dataset.listId === id)
    let parent = fallbackId
    while (!target && parent) {
      target = lists.find(element => element.dataset.listId === parent)
      parent = collection.value.lists.find(list => list.id === parent)?.parentId ?? null
    }
    const destination = target ?? toolbar.value?.querySelector<HTMLButtonElement>('button')
    destination?.focus()
  })
}
function editLink(link: LinkItem) {
  closeInline(false)
  editor.value = 'link'
  editingId.value = link.id
  name.value = link.name
  url.value = link.url
  parentId.value = link.listId ?? ''
  originalParentId = link.listId
  editError.value = ''
  error.value = ''
}
function editList(list: LinkList) {
  closeInline(false)
  editor.value = 'list'
  editingId.value = list.id
  name.value = list.name
  parentId.value = list.parentId ?? ''
  originalParentId = list.parentId
  editError.value = ''
  error.value = ''
}
function cancel() {
  const kind = editor.value
  const id = editingId.value
  editor.value = null
  editingId.value = null
  editError.value = ''
  if (kind && id) focusItem(kind, id, originalParentId)
}
function submit() {
  const id = editingId.value
  if (!editor.value || !id) return
  const saved = commit(current => {
    if (editor.value === 'link') {
      const existing = current.links.find(link => link.id === id)
      if (!existing) throw new Error('This link was removed in another tab. Cancel and add it again to keep it.')
      return saveLink(current, { ...existing, name: name.value, url: url.value, listId: (parentId.value || null) === originalParentId ? existing.listId : parentId.value || null })
    }
    const existing = current.lists.find(list => list.id === id)
    if (!existing) throw new Error('This list was removed in another tab. Cancel and create it again to keep it.')
    return saveList(current, { ...existing, name: name.value, parentId: (parentId.value || null) === originalParentId ? existing.parentId : parentId.value || null })
  }, value => { editError.value = value })
  if (saved) {
    originalParentId = editor.value === 'link'
      ? collection.value.links.find(link => link.id === id)?.listId ?? null
      : collection.value.lists.find(list => list.id === id)?.parentId ?? null
    cancel()
  }
}
function remove() {
  const id = editingId.value
  if (!id) return
  if (commit(current => editor.value === 'link' ? removeLink(current, id) : removeList(current, id), value => { editError.value = value })) cancel()
}
function toggleList(id: string) {
  // Collapsing the draft's branch cancels it, like closing a folder in an explorer.
  let ancestor = collection.value.lists.find(list => list.id === inlineListId.value)
  while (ancestor) {
    if (ancestor.id === id) { closeInline(false); break }
    ancestor = collection.value.lists.find(list => list.id === ancestor?.parentId)
  }
  commit(current => {
    const list = current.lists.find(item => item.id === id)
    return list ? saveList(current, { ...list, collapsed: !list.collapsed }) : current
  })
}

function closeInline(restoreFocus = true) {
  inlineListId.value = undefined
  inlineError.value = ''
  inlineText.value = ''
  const trigger = inlineTrigger
  inlineTrigger = null
  if (restoreFocus) void nextTick(() => {
    if (trigger?.isConnected) trigger.focus()
    else toolbar.value?.querySelector<HTMLButtonElement>('button')?.focus()
  })
}
function addInline(listId: string | null, event: MouseEvent) {
  if (listId !== null) {
    const list = collection.value.lists.find(item => item.id === listId)
    if (!list) return
    if (list.collapsed && !commit(current => {
      const latest = current.lists.find(item => item.id === listId)
      if (!latest) throw new Error('This list was removed in another tab. Choose another list.')
      return saveList(current, { ...latest, collapsed: false })
    })) return
  }
  editor.value = null
  editingId.value = null
  editError.value = ''
  error.value = ''
  inlineError.value = ''
  inlineText.value = ''
  inlineKind.value = 'choose'
  inlineListName.value = listId === null ? 'collection' : listPaths.value.get(listId) ?? 'list'
  // Changing destinations remounts the field, discarding only the unsaved draft.
  inlineListId.value = listId
  inlineTrigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  void nextTick(() => content.value?.querySelector<HTMLButtonElement>('.cl-add-choices button')?.focus())
}
function chooseInline(kind: 'link' | 'list') {
  inlineKind.value = kind
  inlineText.value = ''
  inlineError.value = ''
}
function saveInline(value: string) {
  const destination = inlineListId.value
  if (destination === undefined) return
  const id = crypto.randomUUID()
  if (!commit(current => {
    if (destination !== null && !current.lists.some(list => list.id === destination)) {
      throw new Error('This list was removed in another tab. Cancel and choose another list.')
    }
    return inlineKind.value === 'list'
      ? saveList(current, { id, name: value, parentId: destination, collapsed: false })
      : saveLink(current, { id, name: '', url: value, listId: destination })
  }, value => { inlineError.value = value })) return
  closeInline(false)
  void nextTick(() => {
    const list = [...(content.value?.querySelectorAll<HTMLButtonElement>('[data-list-id]') ?? [])].find(element => element.dataset.listId === id)
    if (list) list.focus()
    else {
      const entry = [...(content.value?.querySelectorAll<HTMLElement>('[data-link-id]') ?? [])].find(element => element.dataset.linkId === id)
      entry?.querySelector<HTMLAnchorElement>('a')?.focus()
    }
  })
}

async function refreshDetails() {
  if (!active || props.view.signal.aborted) return
  detailsController?.abort()
  const controller = new AbortController()
  detailsController = controller
  const alive = () => active && !controller.signal.aborted && !props.view.signal.aborted
  loading.value = true
  detailsError.value = ''
  try {
    const nextAccess = await pageDetailsAccess()
    if (!alive()) return
    access.value = nextAccess
    if (nextAccess !== 'available' || blocked.value) {
      details.value = new Map()
      return
    }
    const pending = [...new Set(collection.value.links.map(link => link.url))]
    const savedAddresses = new Set(pending)
    details.value = new Map([...details.value].filter(([address]) => savedAddresses.has(address)))
    // Limit simultaneous browser reads when opening a larger collection.
    await Promise.all(Array.from({ length: Math.min(pending.length, 4) }, async () => {
      while (pending.length && alive()) {
        const address = pending.shift()!
        try {
          const result = await readPageDetails(address, controller.signal)
          if (alive()) details.value = new Map(details.value).set(address, result)
        } catch {
          if (alive()) {
            const next = new Map(details.value)
            next.delete(address)
            details.value = next
            detailsError.value = 'Some page details could not be read. Your saved links are available; try refreshing.'
          }
        }
      }
    }))
  } finally {
    if (alive()) loading.value = false
  }
}
async function enableDetails() {
  const request = requestPageDetailsAccess()
  const granted = await request
  if (!active || props.view.signal.aborted) return
  await refreshDetails()
  if (!granted) detailsError.value = 'Browser page details are off. You can enable them later; links still use your custom names or addresses.'
}
function onFocus() { void refreshDetails() }
watch([access, loading, blocked], () => {
  if (!hasPanelActions || !active || props.view.signal.aborted) return
  props.view.setPanelActions?.(access.value === 'available' && !blocked.value ? [{
    id: 'refresh-page-details', label: 'Refresh page details', icon: 'refresh',
    disabled: loading.value, onClick: refreshDetails,
  }] : [])
}, { immediate: true })
watch(() => JSON.stringify(collection.value.links.map(link => link.url)), () => { void refreshDetails() }, { immediate: true })
window.addEventListener('focus', onFocus)
onBeforeUnmount(() => {
  active = false
  if (hasPanelActions) props.view.setPanelActions?.([])
  detailsController?.abort()
  unsubscribe()
  window.removeEventListener('focus', onFocus)
})
</script>

<template>
  <div ref="content" class="cl-content fp-stack" @dragend="endDrag" @keydown="dragKeydown">
    <div v-if="!blocked" ref="toolbar" class="cl-toolbar" :class="{ 'cl-toolbar-dragging': dragged }">
      <button class="cl-text-button cl-root-add" type="button" aria-label="Add link or list" title="Add link or list" @click="addInline(null, $event)"><span aria-hidden="true">+</span> Add</button>
      <button class="cl-text-button cl-manage" type="button" :aria-pressed="managing" @click="managing = !managing">{{ managing ? 'Done' : 'Manage' }}</button>
    </div>
    <p v-if="error" class="fp-error" role="alert">{{ error }}</p>
    <p class="cl-move-status" role="status">{{ moveStatus }}</p>
    <template v-if="!blocked">
      <div v-if="dragged" class="cl-root-drop" :class="{ 'cl-drop-active': hovered === null }" @dragenter="dragOver($event, null)" @dragover="dragOver($event, null)" @dragleave="dragLeave" @drop="drop($event, null)">{{ dragged.kind === 'link' ? 'Move to Quick links' : 'Move to top level' }}</div>
      <InlineEditRow v-if="editor && editOrphan" :key="editingId ?? undefined" v-model:name="name" v-model:url="url" v-model:parent-id="parentId" :kind="editor" :choices="choices" :error="editError" @save="submit" @cancel="cancel" @delete="remove" />
      <p v-if="!collection.links.length && !collection.lists.length && inlineListId === undefined" class="fp-muted">Add a quick link, or create a list to start a collection.</p>
      <InlineCreateRow v-if="inlineListId === null && inlineKind !== 'link'" v-model="inlineText" :kind="inlineKind" :label="inlineLabel" :error="inlineError" @choose="chooseInline" @save="saveInline" @cancel="closeInline()" />
      <InlineCreateRow v-if="inlineOrphan" v-model="inlineText" :kind="inlineKind" :label="inlineLabel" :error="inlineError" @choose="chooseInline" @save="saveInline" @cancel="closeInline()" />
      <section v-if="rows.length || inlineListId === null && inlineKind === 'link'" :aria-label="quickLinks.length || inlineListId === null && inlineKind === 'link' ? 'Quick links' : 'Link lists'">
        <div v-if="quickLinks.length || inlineListId === null && inlineKind === 'link'" class="cl-list-heading cl-quick-heading" :class="{ 'cl-drop-active': dragged?.kind === 'link' && hovered === null }" @dragenter="dragged?.kind === 'link' && dragOver($event, null)" @dragover="dragged?.kind === 'link' && dragOver($event, null)" @dragleave="dragLeave" @drop="dragged?.kind === 'link' && drop($event, null)">
          <h3 class="cl-section-title">Quick links</h3>
          <button class="cl-add-link" type="button" aria-label="Add to Quick links" title="Add link or list" @click="addInline(null, $event)">+</button>
        </div>
        <ul class="cl-rows cl-lists" aria-label="Links and lists">
          <li v-if="inlineListId === null && inlineKind === 'link'" class="cl-draft-row">
            <InlineCreateRow v-model="inlineText" :kind="inlineKind" :label="inlineLabel" :error="inlineError" @choose="chooseInline" @save="saveInline" @cancel="closeInline()" />
          </li>
          <li v-for="(row, index) in rows" :key="row.kind === 'list' ? `list:${row.list.id}` : row.kind === 'link' ? `link:${row.link.id}` : `editor:${row.listId}`" :class="{ 'cl-insert-before': insertionMarker?.index === index && insertionMarker.position === 'before', 'cl-insert-after': insertionMarker?.index === index && insertionMarker.position === 'after' }" :style="{ paddingInlineStart: `${Math.min(row.depth, 6) * 14}px`, '--cl-insert-indent': insertionMarker?.index === index ? insertionMarker.indent : undefined }">
            <InlineEditRow v-if="editor && (row.kind === 'list' && editor === 'list' && editingId === row.list.id || row.kind === 'link' && editor === 'link' && editingId === row.link.id)" :key="editingId ?? undefined" v-model:name="name" v-model:url="url" v-model:parent-id="parentId" :kind="editor" :choices="choices" :error="editError" @save="submit" @cancel="cancel" @delete="remove" />
            <div v-else-if="row.kind === 'list'" class="cl-list-heading" :class="{ 'cl-drop-active': hovered === row.list.id, 'cl-drag-source': dragged?.kind === 'list' && dragged.id === row.list.id }" @dragenter="overEntry($event, { kind: 'list', id: row.list.id })" @dragover="overEntry($event, { kind: 'list', id: row.list.id })" @dragleave="dragLeave" @drop="dropEntry($event, { kind: 'list', id: row.list.id })">
              <button class="cl-list-toggle" type="button" :data-list-id="row.list.id" :aria-label="`Toggle list ${listPaths.get(row.list.id)}`" :title="`${listPaths.get(row.list.id)} (Alt+Up/Down to reorder)`" :aria-expanded="!row.list.collapsed" :draggable="canDrag" aria-keyshortcuts="F2 Alt+ArrowUp Alt+ArrowDown" @dragstart="startDrag($event, { kind: 'list', id: row.list.id })" @click="toggleList(row.list.id)" @keydown="reorderKey($event, { kind: 'list', id: row.list.id })" @keydown.f2.stop.prevent="editList(row.list)"><span class="cl-disclosure" aria-hidden="true"></span><span class="cl-list-name">{{ row.list.name }}</span></button>
              <button class="cl-add-link" type="button" :aria-label="`Add to ${listPaths.get(row.list.id)}`" :title="`Add link or list to ${row.list.name}`" @click="addInline(row.list.id, $event)">+</button>
              <button class="cl-text-button cl-edit-button" :class="{ 'cl-edit-visible': managing }" type="button" :aria-label="`Edit list ${row.list.name}`" title="Edit list (F2)" @click="editList(row.list)">Edit</button>
            </div>
            <InlineCreateRow v-else-if="row.kind === 'editor'" v-model="inlineText" :kind="inlineKind" :label="inlineLabel" :error="inlineError" @choose="chooseInline" @save="saveInline" @cancel="closeInline()" />
            <LinkEntry v-else :link="row.link" :details="details.get(row.link.url)" :managing="managing" :can-drag="canDrag" :favourite="favouriteIds.has(row.link.id)" :class="{ 'cl-drag-source': dragged?.kind === 'link' && dragged.id === row.link.id }" :list-name="row.link.listId ? listPaths.get(row.link.listId) : undefined" @dragstart="startDrag($event, { kind: 'link', id: row.link.id })" @dragenter="overEntry($event, { kind: 'link', id: row.link.id })" @dragover="overEntry($event, { kind: 'link', id: row.link.id })" @dragleave="dragLeave" @drop="dropEntry($event, { kind: 'link', id: row.link.id })" @reorder="reorderKey($event, { kind: 'link', id: row.link.id })" @edit="editLink(row.link)" @favourite="toggleFavourite(row.link.id)" />
          </li>
        </ul>
      </section>
      <div v-if="access !== 'available' || !hasPanelActions || loading || detailsError" class="cl-page-details">
        <template v-if="access === 'disabled'">
          <button class="cl-text-button" type="button" @click="enableDetails">Use browser page details</button>
          <p class="fp-muted">Use this browser's history for page titles and cached favicons.</p>
        </template>
        <button v-else-if="access === 'available' && !hasPanelActions" class="cl-text-button cl-refresh" type="button" aria-label="Refresh page details" title="Refresh page details" :disabled="loading" @click="refreshDetails">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1" /></svg>
        </button>
        <p v-else-if="access === 'unavailable'" class="fp-muted">Page titles and favicons are available in the installed extension. Your links work here with custom names or addresses.</p>
        <p v-if="loading && access === 'available'" class="fp-muted" role="status">Reading page details…</p>
        <p v-if="detailsError" class="fp-error" role="status">{{ detailsError }}</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
[data-plugin="curated.links"] .cl-content { position: relative; min-width: 0; font-size: 13px; gap: 8px; }
[data-plugin="curated.links"] .cl-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; min-height: 28px; }
[data-plugin="curated.links"] .cl-toolbar-dragging { visibility: hidden; }
[data-plugin="curated.links"] .cl-manage { margin-inline-start: auto; }
[data-plugin="curated.links"] .cl-root-add { display: flex; align-items: center; gap: 6px; }
[data-plugin="curated.links"] .cl-root-add > span { font-size: 19px; line-height: 1; }
[data-plugin="curated.links"] h3 { margin: 0; font-size: 13px; font-weight: 500; }
[data-plugin="curated.links"] .cl-section-title { color: var(--muted); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-plugin="curated.links"] .cl-rows { list-style: none; padding: 0; margin: 0; min-width: 0; }
[data-plugin="curated.links"] .cl-list-heading { display: flex; gap: 4px; align-items: center; min-width: 0; min-height: 28px; padding-inline: 4px; }
[data-plugin="curated.links"] .cl-list-heading:hover { background: #ffffff09; }
[data-plugin="curated.links"] .cl-list-toggle { display: flex; flex: 1; align-items: center; gap: 8px; min-width: 0; text-align: start; padding: 5px 0; background: transparent; color: inherit; font: inherit; font-weight: 500; }
[data-plugin="curated.links"] .cl-list-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-plugin="curated.links"] .cl-disclosure { width: 5px; height: 5px; flex: 0 0 5px; margin-inline: 2px 3px; border-right: 1px solid currentColor; border-bottom: 1px solid currentColor; transform: rotate(45deg) translateY(-2px); }
[data-plugin="curated.links"] .cl-list-toggle[aria-expanded="false"] .cl-disclosure { transform: rotate(-45deg); }
[data-plugin="curated.links"] .cl-list-toggle[aria-expanded="false"] { color: var(--muted); }
[data-plugin="curated.links"] .cl-add-link { flex: 0 0 24px; width: 24px; height: 24px; padding: 0; background: transparent; color: var(--muted); font: inherit; font-size: 19px; line-height: 1; opacity: 0; pointer-events: none; border-radius: 3px; }
[data-plugin="curated.links"] .cl-list-heading:hover > .cl-add-link,
[data-plugin="curated.links"] .cl-list-heading:focus-within > .cl-add-link { opacity: 1; pointer-events: auto; }
[data-plugin="curated.links"] .cl-add-link:hover { color: white; background: #ffffff12; }
[data-plugin="curated.links"] .cl-list-heading > .cl-text-button { margin-inline-start: auto; }
[data-plugin="curated.links"] .cl-draft-row { min-width: 0; }
[data-plugin="curated.links"] .cl-lists > li { position: relative; min-width: 0; }
[data-plugin="curated.links"] .cl-insert-before::before,
[data-plugin="curated.links"] .cl-insert-after::after { content: ''; position: absolute; inset-inline-start: var(--cl-insert-indent, 0); inset-inline-end: 0; height: 2px; background: var(--accent); pointer-events: none; z-index: 1; }
[data-plugin="curated.links"] .cl-insert-before::before { top: -1px; }
[data-plugin="curated.links"] .cl-insert-after::after { bottom: -1px; }
[data-plugin="curated.links"] .cl-page-details { margin-top: auto; padding-top: 14px; border-top: 1px solid var(--line); }
[data-plugin="curated.links"] .cl-page-details p { margin: 4px 0 0; }
[data-plugin="curated.links"] .cl-refresh { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; }
[data-plugin="curated.links"] .cl-root-drop { position: absolute; inset-block-start: 0; inset-inline: 0; box-sizing: border-box; min-height: 28px; padding: 4px 8px; border: 1px dashed var(--line); border-radius: 3px; color: var(--muted); text-align: center; }
[data-plugin="curated.links"] .cl-root-drop.cl-drop-active,
[data-plugin="curated.links"] .cl-list-heading.cl-drop-active { background: #ffffff15; outline: 1px solid var(--accent); outline-offset: -1px; color: inherit; }
[data-plugin="curated.links"] .cl-move-status { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
@media (hover: none) {
  [data-plugin="curated.links"] .cl-list-heading > .cl-add-link { opacity: 1; pointer-events: auto; }
}
</style>

<style>
[data-plugin="curated.links"] .cl-text-button { background: transparent; color: var(--muted); font-size: 12px; padding: 6px 2px; border: 0; flex-shrink: 0; }
[data-plugin="curated.links"] .cl-text-button:hover:not(:disabled) { color: white; }
[data-plugin="curated.links"] .cl-text-button:disabled { opacity: .6; cursor: default; }
[data-plugin="curated.links"] .cl-drag-source { opacity: .45; }
[data-plugin="curated.links"] .cl-edit-button { opacity: 0; pointer-events: none; }
[data-plugin="curated.links"] .cl-edit-visible,
[data-plugin="curated.links"] .cl-entry:hover > .cl-edit-button,
[data-plugin="curated.links"] .cl-entry:focus-within > .cl-edit-button,
[data-plugin="curated.links"] .cl-list-heading:hover > .cl-edit-button,
[data-plugin="curated.links"] .cl-list-heading:focus-within > .cl-edit-button { opacity: 1; pointer-events: auto; }
@media (hover: none) {
  [data-plugin="curated.links"] .cl-edit-button { opacity: 1; pointer-events: auto; }
}
</style>
