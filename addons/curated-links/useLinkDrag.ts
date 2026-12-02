import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { listChoices, type EntryPlacement, type LinkCollection, type MoveEntry } from './model'

type Destination = { parentId: string | null; placement?: EntryPlacement }

/** A drag belongs to this mounted view; never interpret dropped URLs or files as saved entries. */
export function useLinkDrag(collection: Ref<LinkCollection>, enabled: Ref<boolean>, move: (entry: MoveEntry, parentId: string | null, placement?: EntryPlacement) => void) {
  const dragged = ref<MoveEntry | null>(null)
  // undefined means no target; null means the root destination.
  const hovered = ref<string | null>()
  const insertion = ref<EntryPlacement | null>(null)
  const parents = computed(() => {
    const entry = dragged.value
    if (!entry || !enabled.value) return new Set<string | null>()
    const source = find(entry)
    if (!source) return new Set<string | null>()
    return new Set<string | null>([null, ...listChoices(collection.value, entry.kind === 'list' ? entry.id : undefined).map(choice => choice.id)])
  })
  function find(entry: MoveEntry) {
    return entry.kind === 'link'
      ? collection.value.links.find(link => link.id === entry.id)
      : collection.value.lists.find(list => list.id === entry.id)
  }
  function parent(entry: NonNullable<ReturnType<typeof find>>) {
    return 'listId' in entry ? entry.listId : entry.parentId
  }
  function allowed(destination: Destination | undefined) {
    const source = dragged.value && find(dragged.value)
    if (!source || !destination || !parents.value.has(destination.parentId)) return false
    if (destination.placement) return destination.placement.id !== source.id
    return parent(source) !== destination.parentId
  }
  function end() {
    dragged.value = null
    hovered.value = undefined
    insertion.value = null
  }
  function start(event: DragEvent, entry: MoveEntry) {
    if (!enabled.value || !event.dataTransfer) { event.preventDefault(); return }
    event.stopPropagation()
    event.dataTransfer.clearData()
    event.dataTransfer.setData('application/x-frogpond-links', JSON.stringify(entry))
    event.dataTransfer.effectAllowed = 'move'
    dragged.value = entry
    hovered.value = undefined
    insertion.value = null
  }
  function show(event: DragEvent, destination: Destination | undefined) {
    event.stopPropagation()
    if (!dragged.value) return
    const valid = allowed(destination)
    if (event.dataTransfer) event.dataTransfer.dropEffect = valid ? 'move' : 'none'
    hovered.value = valid && !destination?.placement ? destination?.parentId : undefined
    insertion.value = valid ? destination?.placement ?? null : null
    if (valid) event.preventDefault()
  }
  function over(event: DragEvent, parentId: string | null) {
    show(event, { parentId })
  }
  function destinationFor(event: DragEvent, entry: MoveEntry): Destination | undefined {
    const target = find(entry)
    if (!target || !(event.currentTarget instanceof HTMLElement)) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const offset = event.clientY - bounds.top
    // List centres retain the existing move-inside gesture; their edges reorder siblings.
    if (entry.kind === 'list' && (!bounds.height || offset >= bounds.height / 4 && offset <= bounds.height * 3 / 4)) {
      return { parentId: entry.id }
    }
    return { parentId: parent(target), placement: { id: entry.id, position: offset < bounds.height / 2 ? 'before' : 'after' } }
  }
  function overEntry(event: DragEvent, entry: MoveEntry) {
    show(event, destinationFor(event, entry))
  }
  function leave(event: DragEvent) {
    if (event.currentTarget instanceof HTMLElement && event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    hovered.value = undefined
    insertion.value = null
  }
  function finish(event: DragEvent, destination: Destination | undefined) {
    if (!dragged.value) return
    event.preventDefault()
    event.stopPropagation()
    const entry = dragged.value
    const valid = allowed(destination)
    end()
    if (valid && destination) move(entry, destination.parentId, destination.placement)
  }
  function drop(event: DragEvent, parentId: string | null) {
    finish(event, { parentId })
  }
  function dropEntry(event: DragEvent, entry: MoveEntry) {
    finish(event, destinationFor(event, entry))
  }
  function keydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !dragged.value) return
    event.preventDefault()
    event.stopPropagation()
    end()
  }

  watch(enabled, value => { if (!value) end() })
  onBeforeUnmount(end)
  return { dragged, hovered, insertion, start, over, overEntry, leave, drop, dropEntry, end, keydown }
}
