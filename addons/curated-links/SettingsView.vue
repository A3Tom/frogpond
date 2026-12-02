<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import type { Json, PluginContext, ViewContext } from '../../src/plugins/sdk'
import { emptyCollection, readCollection } from './model'

const props = defineProps<{ context: PluginContext; view: ViewContext }>()
const collection = ref(emptyCollection())
const error = ref('')
const blocked = ref(false)
let active = !props.view.signal.aborted

const message = (cause: unknown) => cause instanceof Error ? cause.message : 'Your link preference could not be saved. Try again.'
const readSaved = () => readCollection(props.context.storage.read<Json>(emptyCollection()))
function receive() {
  if (!active) return
  try {
    collection.value = readSaved()
    blocked.value = false
    error.value = ''
  } catch (cause) {
    blocked.value = true
    error.value = message(cause)
  }
}
receive()
const unsubscribe = active ? props.context.storage.subscribe(receive) : () => {}

function save(event: Event) {
  if (!active || props.view.signal.aborted) return
  const input = event.currentTarget as HTMLInputElement
  const openInNewTab = input.checked
  let read = false
  try {
    // Keep additions and edits made by another tab or the drawer while settings stay open.
    const current = readSaved()
    read = true
    collection.value = current
    const next = { ...current, openInNewTab }
    if (current.openInNewTab !== openInNewTab) props.context.storage.write(next)
    collection.value = next
    blocked.value = false
    error.value = ''
  } catch (cause) {
    blocked.value = !read
    error.value = message(cause)
    input.checked = collection.value.openInNewTab
  }
}

function dispose() {
  if (!active) return
  active = false
  unsubscribe()
  props.view.signal.removeEventListener('abort', dispose)
}
props.view.signal.addEventListener('abort', dispose, { once: true })
onBeforeUnmount(dispose)
</script>

<template>
  <div class="fp-stack">
    <label class="fp-row"><input type="checkbox" :checked="collection.openInNewTab" :disabled="blocked" @change="save" />Open links in a new tab</label>
    <p class="fp-muted">Turn off to open drawer and favourite links in the current tab.</p>
    <p v-if="error" class="fp-error" role="alert">{{ error }}</p>
  </div>
</template>
