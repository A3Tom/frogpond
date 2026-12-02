<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { Json, PluginContext, ViewContext } from '../../src/plugins/sdk'
import { emptyCollection, readCollection, reorderFavourite, type LinkCollection, type LinkItem } from './model'
import { pageDetailsAccess, readPageDetails, type PageDetails } from './browser'
import EntryIcon from './EntryIcon.vue'

const props = defineProps<{ context: PluginContext; view: ViewContext }>()
const content = ref<HTMLElement>()
const collection = ref<LinkCollection>(emptyCollection())
const error = ref('')
const blocked = ref(false)
const status = ref('')
const details = shallowRef(new Map<string, PageDetails>())
const failedIcons = ref(new Set<string>())
const detailsError = ref('')
const dragged = ref<string | null>(null)
const hovered = ref<{ id: string; after: boolean } | null>(null)
let active = !props.view.signal.aborted
let detailsController: AbortController | undefined

const favourites = computed(() => {
  const byId = new Map(collection.value.links.map(link => [link.id, link]))
  return collection.value.favouriteIds.flatMap(id => byId.get(id) ?? [])
})
const label = (link: LinkItem) => link.name || details.value.get(link.url)?.title || link.url
const canDrag = computed(() => active && !props.view.signal.aborted && !blocked.value && favourites.value.length > 1)

function message(cause: unknown) {
  return cause instanceof Error ? cause.message : 'Your quick link order could not be saved. Try again.'
}
function readSaved() {
  return readCollection(props.context.storage.read<Json>(emptyCollection()))
}
function endDrag() {
  dragged.value = null
  hovered.value = null
}
function receive() {
  if (!active) return
  try {
    collection.value = readSaved()
    blocked.value = false
    error.value = ''
  } catch (cause) {
    blocked.value = true
    error.value = message(cause)
    details.value = new Map()
    detailsController?.abort()
    endDrag()
  }
}
receive()
const unsubscribe = active ? props.context.storage.subscribe(receive) : () => {}

function focusLink(id: string) {
  void nextTick(() => {
    const link = [...(content.value?.querySelectorAll<HTMLAnchorElement>('[data-favourite-id]') ?? [])]
      .find(element => element.dataset.favouriteId === id)
    link?.focus()
  })
}
function move(id: string, destination: (current: LinkCollection) => string | null) {
  if (!active || props.view.signal.aborted) return
  try {
    const current = readSaved()
    const next = reorderFavourite(current, id, destination(current))
    if (next !== current) props.context.storage.write(next)
    collection.value = next
    blocked.value = false
    error.value = ''
    const link = next.links.find(item => item.id === id)
    if (link && next !== current) status.value = `${label(link)} moved to position ${next.favouriteIds.indexOf(id) + 1} of ${next.favouriteIds.length}.`
    focusLink(id)
  } catch (cause) {
    error.value = message(cause)
  }
}
function step(id: string, direction: -1 | 1) {
  move(id, current => {
    const index = current.favouriteIds.indexOf(id)
    // The model validates a removed source. An edge move stays a no-op.
    if (index < 0) return null
    if (direction < 0) return current.favouriteIds[Math.max(0, index - 1)] ?? null
    if (index === current.favouriteIds.length - 1) return id
    return current.favouriteIds[index + 2] ?? null
  })
}
function keydown(event: KeyboardEvent, id?: string) {
  if (event.isComposing) return
  if (event.key === 'Escape' && dragged.value) {
    event.preventDefault()
    event.stopPropagation()
    endDrag()
  } else if (id && event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault()
    event.stopPropagation()
    step(id, event.key === 'ArrowLeft' ? -1 : 1)
  }
}
function startDrag(event: DragEvent, id: string) {
  if (!canDrag.value || !event.dataTransfer) { event.preventDefault(); return }
  event.stopPropagation()
  event.dataTransfer.clearData()
  event.dataTransfer.setData('application/x-frogpond-favourite', id)
  event.dataTransfer.effectAllowed = 'move'
  dragged.value = id
  hovered.value = null
}
function dragOver(event: DragEvent, id?: string) {
  if (!dragged.value) return
  event.stopPropagation()
  if (!canDrag.value || id === dragged.value) {
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
    hovered.value = null
    return
  }
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  hovered.value = id ? { id, after: event.clientX >= bounds.left + bounds.width / 2 } : { id: '', after: true }
}
function dragLeave(event: DragEvent) {
  const target = event.currentTarget as HTMLElement
  if (event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return
  hovered.value = null
}
function drop(event: DragEvent, targetId?: string) {
  const id = dragged.value
  if (!id) return
  event.preventDefault()
  event.stopPropagation()
  const after = hovered.value !== null && hovered.value.id === targetId && hovered.value.after
  const allowed = canDrag.value && id !== targetId
  endDrag()
  if (!allowed) return
  move(id, current => {
    if (!targetId) return null
    const others = current.favouriteIds.filter(item => item !== id)
    const index = others.indexOf(targetId)
    if (index < 0) throw new Error('This quick link was removed from favourites in another tab. Choose another position.')
    return after ? others[index + 1] ?? null : targetId
  })
}

async function refreshDetails() {
  detailsController?.abort()
  const controller = new AbortController()
  detailsController = controller
  const alive = () => active && !props.view.signal.aborted && !controller.signal.aborted
  if (!alive()) return
  detailsError.value = ''
  try {
    const access = await pageDetailsAccess()
    if (!alive()) return
    if (access !== 'available' || blocked.value) { details.value = new Map(); return }
    const pending = [...new Set(favourites.value.map(link => link.url))]
    const addresses = new Set(pending)
    details.value = new Map([...details.value].filter(([url]) => addresses.has(url)))
    failedIcons.value = new Set()
    await Promise.all(Array.from({ length: Math.min(pending.length, 4) }, async () => {
      while (pending.length && alive()) {
        const url = pending.shift()!
        try {
          const result = await readPageDetails(url, controller.signal)
          if (alive()) details.value = new Map(details.value).set(url, result)
        } catch {
          if (alive()) detailsError.value = 'Some page icons could not be read. Your quick links are still available.'
        }
      }
    }))
  } catch {
    if (alive()) detailsError.value = 'Page icons could not be read. Your quick links are still available.'
  }
}
function failIcon(url: string) { failedIcons.value = new Set(failedIcons.value).add(url) }
function onFocus() { void refreshDetails() }
watch(() => JSON.stringify([blocked.value, ...new Set(favourites.value.map(link => link.url).sort())]), () => { void refreshDetails() }, { immediate: true })
if (active) window.addEventListener('focus', onFocus)
function dispose() {
  if (!active) return
  active = false
  detailsController?.abort()
  unsubscribe()
  endDrag()
  window.removeEventListener('focus', onFocus)
  props.view.signal.removeEventListener('abort', dispose)
}
props.view.signal.addEventListener('abort', dispose, { once: true })
onBeforeUnmount(dispose)
</script>

<template>
  <nav ref="content" class="cl-favourites" aria-label="Favourite quick links" @dragend="endDrag" @keydown="keydown($event)">
    <p v-if="error" class="fp-error cl-quick-message" role="alert">{{ error }}</p>
    <template v-if="!blocked">
      <p v-if="!favourites.length" class="fp-muted cl-quick-message">Favourite links in Links to keep them here.</p>
      <ul v-else class="cl-quick-tiles" :class="{ 'cl-quick-end': hovered?.id === '' }" @dragenter.self="dragOver($event)" @dragover.self="dragOver($event)" @dragleave.self="dragLeave" @drop.self="drop($event)">
        <li v-for="link in favourites" :key="link.id" class="cl-quick-tile" :class="{ 'cl-quick-source': dragged === link.id, 'cl-quick-before': hovered?.id === link.id && !hovered.after, 'cl-quick-after': hovered?.id === link.id && hovered.after }" @dragenter="dragOver($event, link.id)" @dragover="dragOver($event, link.id)" @dragleave="dragLeave" @drop="drop($event, link.id)">
          <a class="cl-quick-link" :data-favourite-id="link.id" :href="link.url" :target="collection.openInNewTab ? '_blank' : '_self'" rel="noopener noreferrer" :title="`${label(link)}\n${link.url}`" :draggable="canDrag" aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" @dragstart="startDrag($event, link.id)" @keydown="keydown($event, link.id)">
            <span class="cl-quick-icon" aria-hidden="true">
              <img v-if="details.get(link.url)?.faviconUrl && !failedIcons.has(link.url)" :src="details.get(link.url)?.faviconUrl ?? undefined" alt="" width="32" height="32" draggable="false" @error="failIcon(link.url)" />
              <EntryIcon v-else class="cl-quick-placeholder" />
            </span>
            <span class="cl-quick-name">{{ label(link) }}</span>
          </a>
        </li>
      </ul>
      <p v-if="detailsError" class="fp-muted cl-quick-message" role="status">{{ detailsError }}</p>
    </template>
    <p class="cl-quick-status" role="status">{{ status }}</p>
  </nav>
</template>

<style scoped>
[data-plugin="curated.links"] .cl-favourites { width: 100%; max-width: 680px; min-width: 0; margin-inline: auto; text-align: center; }
[data-plugin="curated.links"] .cl-quick-tiles { display: flex; justify-content: center; flex-wrap: wrap; gap: 8px; list-style: none; margin: 0; padding: 4px; min-width: 0; border-radius: 8px; }
[data-plugin="curated.links"] .cl-quick-tile { position: relative; width: 80px; min-width: 0; border-radius: 6px; }
[data-plugin="curated.links"] .cl-quick-link { display: flex; align-items: center; flex-direction: column; gap: 8px; min-width: 0; padding: 8px 4px; border-radius: 6px; color: inherit; text-decoration: none; font-size: 12px; text-shadow: 0 1px 4px #000a; }
[data-plugin="curated.links"] .cl-quick-link:hover { background: #ffffff12; }
[data-plugin="curated.links"] .cl-quick-link:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
[data-plugin="curated.links"] .cl-quick-icon { display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: 10px; background: #161a2080; box-shadow: 0 1px 4px #0002; }
[data-plugin="curated.links"] .cl-quick-icon img { width: 28px; height: 28px; object-fit: contain; }
[data-plugin="curated.links"] .cl-quick-icon .cl-quick-placeholder { width: 24px; height: 24px; flex-basis: 24px; }
[data-plugin="curated.links"] .cl-quick-name { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.4; }
[data-plugin="curated.links"] .cl-quick-source { opacity: .45; }
[data-plugin="curated.links"] .cl-quick-before::before,
[data-plugin="curated.links"] .cl-quick-after::after { content: ''; position: absolute; inset-block: 2px; width: 2px; border-radius: 2px; background: var(--accent); pointer-events: none; }
[data-plugin="curated.links"] .cl-quick-before::before { inset-inline-start: -5px; }
[data-plugin="curated.links"] .cl-quick-after::after { inset-inline-end: -5px; }
[data-plugin="curated.links"] .cl-quick-end { outline: 1px dashed var(--accent); outline-offset: 2px; }
[data-plugin="curated.links"] .cl-quick-message { margin: 8px 0; font-size: 12px; }
[data-plugin="curated.links"] .cl-quick-status { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
