<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue'
import type { Json, PluginContext, ViewContext } from '../../src/plugins/sdk'
import { emptyCollection, listChoices, readCollection, removeLink, removeList, saveLink, saveList, type LinkCollection, type LinkItem, type LinkList } from './model'
import { pageDetailsAccess, readPageDetails, requestPageDetailsAccess, type PageDetails, type PageDetailsAccess } from './browser'
import LinkEntry from './LinkEntry.vue'
import InlineCreateRow from './InlineCreateRow.vue'

const props = defineProps<{ context: PluginContext; view: ViewContext }>()
const collection = ref<LinkCollection>(emptyCollection())
const blocked = ref(false)
const error = ref('')
const managing = ref(false)
const editor = ref<'link' | 'list' | null>(null)
const editingId = ref<string | null>(null)
const name = ref('')
const url = ref('')
const parentId = ref('')
const form = ref<HTMLFormElement>()
const toolbar = ref<HTMLElement>()
const content = ref<HTMLElement>()
// undefined means closed; null is the Quick links destination.
const inlineListId = ref<string | null>()
const inlineKind = ref<'choose' | 'link' | 'list'>('choose')
const inlineError = ref('')
const inlineText = ref('')
const inlineListName = ref('Quick links')
let inlineTrigger: HTMLElement | null = null
const headingId = useId()
const access = ref<PageDetailsAccess>('unavailable')
const details = shallowRef(new Map<string, PageDetails>())
const detailsError = ref('')
const loading = ref(false)
let active = true
let detailsController: AbortController | undefined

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
    props.context.storage.write(next)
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
const inlineOrphan = computed(() => inlineListId.value != null && !collection.value.lists.some(list => list.id === inlineListId.value))
const inlineLabel = computed(() => inlineKind.value === 'choose' ? `Add to ${inlineListName.value}`
  : inlineKind.value === 'list' && inlineListId.value === null ? 'New list at top level'
    : `New ${inlineKind.value} in ${inlineListId.value === null ? 'Quick links' : inlineListName.value}`)
type Row = { kind: 'list'; list: LinkList; depth: number } | { kind: 'link'; link: LinkItem; depth: number } | { kind: 'editor'; listId: string; depth: number }
const rows = computed<Row[]>(() => {
  const children = new Map<string | null, LinkList[]>()
  const links = new Map<string, LinkItem[]>()
  for (const list of collection.value.lists) {
    const siblings = children.get(list.parentId) ?? []
    siblings.push(list)
    children.set(list.parentId, siblings)
  }
  for (const link of collection.value.links) {
    if (link.listId === null) continue
    const siblings = links.get(link.listId) ?? []
    siblings.push(link)
    links.set(link.listId, siblings)
  }
  const pending: Row[] = [...(children.get(null) ?? [])].reverse().map(list => ({ kind: 'list', list, depth: 0 }))
  const result: Row[] = []
  while (pending.length) {
    const row = pending.pop()!
    result.push(row)
    if (row.kind !== 'list' || row.list.collapsed) continue
    const nested: Row[] = [
      ...(inlineListId.value === row.list.id ? [{ kind: 'editor' as const, listId: row.list.id, depth: row.depth + 1 }] : []),
      ...(links.get(row.list.id) ?? []).map(link => ({ kind: 'link' as const, link, depth: row.depth + 1 })),
      ...(children.get(row.list.id) ?? []).map(list => ({ kind: 'list' as const, list, depth: row.depth + 1 })),
    ]
    pending.push(...nested.reverse())
  }
  return result
})

function focusEditor() {
  void nextTick(() => form.value?.querySelector<HTMLInputElement>('input')?.focus())
}
function editLink(link: LinkItem) {
  closeInline(false)
  editor.value = 'link'
  editingId.value = link.id
  name.value = link.name
  url.value = link.url
  parentId.value = link.listId ?? ''
  error.value = ''
  focusEditor()
}
function editList(list: LinkList) {
  closeInline(false)
  editor.value = 'list'
  editingId.value = list.id
  name.value = list.name
  parentId.value = list.parentId ?? ''
  error.value = ''
  focusEditor()
}
function cancel() {
  editor.value = null
  editingId.value = null
  error.value = ''
  void nextTick(() => toolbar.value?.querySelector<HTMLButtonElement>('button')?.focus())
}
function submit() {
  const saved = commit(current => {
    if (editor.value === 'link') {
      if (editingId.value && !current.links.some(link => link.id === editingId.value)) throw new Error('This link was removed in another tab. Add it again to keep it.')
      return saveLink(current, { id: editingId.value ?? crypto.randomUUID(), name: name.value, url: url.value, listId: parentId.value || null })
    }
    const existing = current.lists.find(list => list.id === editingId.value)
    if (editingId.value && !existing) throw new Error('This list was removed in another tab. Create it again to keep it.')
    return saveList(current, { id: editingId.value ?? crypto.randomUUID(), name: name.value, parentId: parentId.value || null, collapsed: existing?.collapsed ?? false })
  })
  if (saved) cancel()
}
function remove() {
  const id = editingId.value
  if (!id) return
  if (commit(current => editor.value === 'link' ? removeLink(current, id) : removeList(current, id))) cancel()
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
watch(() => JSON.stringify(collection.value.links.map(link => link.url)), () => { void refreshDetails() }, { immediate: true })
window.addEventListener('focus', onFocus)
onBeforeUnmount(() => {
  active = false
  detailsController?.abort()
  unsubscribe()
  window.removeEventListener('focus', onFocus)
})
</script>

<template>
  <div ref="content" class="cl-content fp-stack">
    <div v-if="!blocked" ref="toolbar" class="cl-toolbar">
      <button class="cl-text-button cl-root-add" type="button" aria-label="Add link or list" title="Add link or list" @click="addInline(null, $event)"><span aria-hidden="true">+</span> Add</button>
      <button class="cl-text-button cl-manage" type="button" :aria-pressed="managing" @click="managing = !managing">{{ managing ? 'Done' : 'Manage' }}</button>
    </div>
    <p v-if="error" class="fp-error" role="alert">{{ error }}</p>
    <form v-if="editor && !blocked" ref="form" class="fp-stack cl-editor" :aria-labelledby="headingId" @submit.prevent="submit" @keydown.esc.stop.prevent="cancel">
      <h3 :id="headingId">{{ editingId ? 'Edit' : 'New' }} {{ editor }}</h3>
      <label v-if="editor === 'link'" class="fp-label">Link address
        <input v-model="url" class="fp-input" type="text" required maxlength="4096" placeholder="example.com" autocomplete="off" />
      </label>
      <label class="fp-label">{{ editor === 'link' ? 'Display name (optional)' : 'List name' }}
        <input v-model="name" class="fp-input" :required="editor === 'list'" maxlength="100" autocomplete="off" />
      </label>
      <label class="fp-label">{{ editor === 'link' ? 'List' : 'Parent list' }}
        <select v-model="parentId" class="fp-input">
          <option value="">{{ editor === 'link' ? 'Quick links' : 'Top level' }}</option>
          <option v-for="choice in choices" :key="choice.id" :value="choice.id">{{ choice.label }}</option>
        </select>
      </label>
      <p v-if="editor === 'link'" class="fp-muted">Leave the display name blank to use the visited page title, or its address.</p>
      <div class="cl-toolbar">
        <button class="fp-button" type="submit">{{ editingId ? 'Save changes' : editor === 'link' ? 'Add link' : 'Create list' }}</button>
        <button class="cl-text-button" type="button" @click="cancel">Cancel</button>
        <button v-if="editingId" class="cl-text-button cl-delete" type="button" @click="remove">Delete {{ editor }}</button>
      </div>
      <p v-if="editingId && editor === 'list'" class="fp-muted">Deleting a list moves its links and nested lists to its parent.</p>
    </form>

    <template v-if="!blocked">
      <p v-if="!collection.links.length && !collection.lists.length && inlineListId === undefined" class="fp-muted">Add a quick link, or create a list to start a collection.</p>
      <InlineCreateRow v-if="inlineListId === null && inlineKind !== 'link'" v-model="inlineText" :kind="inlineKind" :label="inlineLabel" :error="inlineError" @choose="chooseInline" @save="saveInline" @cancel="closeInline()" />
      <section v-if="quickLinks.length || inlineListId === null && inlineKind === 'link'" aria-label="Quick links">
        <div class="cl-list-heading cl-quick-heading">
          <h3 class="cl-section-title">Quick links</h3>
          <button class="cl-add-link" type="button" aria-label="Add to Quick links" title="Add link or list" @click="addInline(null, $event)">+</button>
        </div>
        <ul class="cl-rows">
          <li v-if="inlineListId === null && inlineKind === 'link'" class="cl-draft-row">
            <InlineCreateRow v-model="inlineText" :kind="inlineKind" :label="inlineLabel" :error="inlineError" @choose="chooseInline" @save="saveInline" @cancel="closeInline()" />
          </li>
          <li v-for="link in quickLinks" :key="link.id">
            <LinkEntry :link="link" :details="details.get(link.url)" :managing="managing" @edit="editLink(link)" />
          </li>
        </ul>
      </section>
      <InlineCreateRow v-if="inlineOrphan" v-model="inlineText" :kind="inlineKind" :label="inlineLabel" :error="inlineError" @choose="chooseInline" @save="saveInline" @cancel="closeInline()" />
      <ul v-if="rows.length" class="cl-rows cl-lists" aria-label="Link lists">
        <li v-for="row in rows" :key="row.kind === 'list' ? `list:${row.list.id}` : row.kind === 'link' ? `link:${row.link.id}` : `editor:${row.listId}`" :style="{ paddingInlineStart: `${Math.min(row.depth, 6) * 14}px` }">
          <div v-if="row.kind === 'list'" class="cl-list-heading">
            <button class="cl-list-toggle" type="button" :data-list-id="row.list.id" :aria-label="`Toggle list ${listPaths.get(row.list.id)}`" :title="listPaths.get(row.list.id)" :aria-expanded="!row.list.collapsed" @click="toggleList(row.list.id)"><span class="cl-disclosure" aria-hidden="true"></span><span class="cl-list-name">{{ row.list.name }}</span></button>
            <button class="cl-add-link" type="button" :aria-label="`Add to ${listPaths.get(row.list.id)}`" :title="`Add link or list to ${row.list.name}`" @click="addInline(row.list.id, $event)">+</button>
            <button v-if="managing" class="cl-text-button" type="button" :aria-label="`Edit list ${row.list.name}`" @click="editList(row.list)">Edit</button>
          </div>
          <InlineCreateRow v-else-if="row.kind === 'editor'" v-model="inlineText" :kind="inlineKind" :label="inlineLabel" :error="inlineError" @choose="chooseInline" @save="saveInline" @cancel="closeInline()" />
          <LinkEntry v-else :link="row.link" :details="details.get(row.link.url)" :managing="managing" :list-name="row.link.listId ? listPaths.get(row.link.listId) : undefined" @edit="editLink(row.link)" />
        </li>
      </ul>
      <div class="cl-page-details">
        <template v-if="access === 'disabled'">
          <button class="cl-text-button" type="button" @click="enableDetails">Use browser page details</button>
          <p class="fp-muted">Use this browser's history for page titles and cached favicons.</p>
        </template>
        <button v-else-if="access === 'available'" class="cl-text-button" type="button" :disabled="loading" @click="refreshDetails">{{ loading ? 'Reading page details…' : 'Refresh page details' }}</button>
        <p v-else class="fp-muted">Page titles and favicons are available in the installed extension. Your links work here with custom names or addresses.</p>
        <p v-if="detailsError" class="fp-error" role="status">{{ detailsError }}</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
[data-plugin="curated.links"] .cl-content { min-width: 0; font-size: 13px; gap: 8px; }
[data-plugin="curated.links"] .cl-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
[data-plugin="curated.links"] .cl-manage { margin-inline-start: auto; }
[data-plugin="curated.links"] .cl-root-add { display: flex; align-items: center; gap: 6px; }
[data-plugin="curated.links"] .cl-root-add > span { font-size: 19px; line-height: 1; }
[data-plugin="curated.links"] .cl-editor { padding: 14px 0; border-block: 1px solid var(--line); }
[data-plugin="curated.links"] h3 { margin: 0; font-size: 13px; font-weight: 500; }
[data-plugin="curated.links"] .cl-section-title { color: var(--muted); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-plugin="curated.links"] .cl-rows { list-style: none; padding: 0; margin: 0; min-width: 0; }
[data-plugin="curated.links"] .cl-list-heading { display: flex; gap: 4px; align-items: center; min-width: 0; min-height: 28px; padding-inline: 4px; }
[data-plugin="curated.links"] .cl-list-heading:hover { background: #ffffff09; }
[data-plugin="curated.links"] .cl-list-toggle { display: flex; align-items: center; gap: 8px; min-width: 0; text-align: start; padding: 5px 0; background: transparent; color: inherit; font: inherit; font-weight: 500; }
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
[data-plugin="curated.links"] .cl-lists > li { min-width: 0; }
[data-plugin="curated.links"] .cl-page-details { margin-top: auto; padding-top: 14px; border-top: 1px solid var(--line); }
[data-plugin="curated.links"] .cl-page-details p { margin: 4px 0 0; }
[data-plugin="curated.links"] .cl-delete { margin-inline-start: auto; }
[data-plugin="curated.links"] select { color-scheme: dark; }
@media (hover: none) {
  [data-plugin="curated.links"] .cl-list-heading > .cl-add-link { opacity: 1; pointer-events: auto; }
}
</style>

<style>
[data-plugin="curated.links"] .cl-text-button { background: transparent; color: var(--muted); font-size: 12px; padding: 6px 2px; border: 0; flex-shrink: 0; }
[data-plugin="curated.links"] .cl-text-button:hover:not(:disabled) { color: white; }
[data-plugin="curated.links"] .cl-text-button:disabled { opacity: .6; cursor: default; }
</style>
