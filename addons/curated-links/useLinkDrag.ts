import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { listChoices, type LinkCollection, type MoveEntry } from './model'

/** A drag belongs to this mounted view; never interpret dropped URLs or files as saved entries. */
export function useLinkDrag(collection: Ref<LinkCollection>, enabled: Ref<boolean>, move: (entry: MoveEntry, parentId: string | null) => void) {
  const dragged = ref<MoveEntry | null>(null)
  // undefined means no target; null means the root destination.
  const hovered = ref<string | null>()
  const parents = computed(() => {
    const entry = dragged.value
    if (!entry || !enabled.value) return new Set<string | null>()
    const source = entry.kind === 'link'
      ? collection.value.links.find(link => link.id === entry.id)
      : collection.value.lists.find(list => list.id === entry.id)
    if (!source) return new Set<string | null>()
    const currentParent = 'listId' in source ? source.listId : source.parentId
    const targets = new Set<string | null>([null, ...listChoices(collection.value, entry.kind === 'list' ? entry.id : undefined).map(choice => choice.id)])
    targets.delete(currentParent)
    return targets
  })

  function end() {
    dragged.value = null
    hovered.value = undefined
  }
  function start(event: DragEvent, entry: MoveEntry) {
    if (!enabled.value || !event.dataTransfer) { event.preventDefault(); return }
    event.stopPropagation()
    event.dataTransfer.clearData()
    event.dataTransfer.setData('application/x-frogpond-links', JSON.stringify(entry))
    event.dataTransfer.effectAllowed = 'move'
    dragged.value = entry
    hovered.value = undefined
  }
  function over(event: DragEvent, parentId: string | null) {
    event.stopPropagation()
    if (!dragged.value) return
    const allowed = parents.value.has(parentId)
    if (event.dataTransfer) event.dataTransfer.dropEffect = allowed ? 'move' : 'none'
    hovered.value = allowed ? parentId : undefined
    if (allowed) event.preventDefault()
  }
  function leave(event: DragEvent, parentId: string | null) {
    if (event.currentTarget instanceof HTMLElement && event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    if (hovered.value === parentId) hovered.value = undefined
  }
  function drop(event: DragEvent, parentId: string | null) {
    if (!dragged.value) return
    event.preventDefault()
    event.stopPropagation()
    const entry = dragged.value
    const allowed = parents.value.has(parentId)
    end()
    if (allowed) move(entry, parentId)
  }
  function keydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !dragged.value) return
    event.preventDefault()
    event.stopPropagation()
    end()
  }

  watch(enabled, value => { if (!value) end() })
  onBeforeUnmount(end)
  return { dragged, hovered, start, over, leave, drop, end, keydown }
}
