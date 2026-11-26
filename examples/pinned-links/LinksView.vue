<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { Json, PluginContext, ViewContext } from '../../src/plugins/sdk'
interface Link { id: string; name: string; url: string }
const props = defineProps<{ context: PluginContext; view: ViewContext }>()
function read(): Link[] {
  const value = props.context.storage.read<Json>({ version: 1, links: [] }) as { version?: number; links?: Link[] }
  if (value?.version !== 1 || !Array.isArray(value.links)) throw new Error('Pinned links data uses an unsupported format. Your data has been retained.')
  return value.links
}
const links = ref(read())
const unsubscribe = props.context.storage.subscribe(() => { links.value = read() })
onBeforeUnmount(unsubscribe)
const name = ref('')
const url = ref('')
const editing = ref<string | null>(null)
const error = ref('')
const compact = computed(() => props.view.kind === 'widget')
const visible = computed(() => compact.value ? links.value.slice(0, 3) : links.value)
function save(next: Link[]) { props.context.storage.write({ version: 1, links: next as unknown as Json }); links.value = next }
function cancel() { editing.value = null; name.value = ''; url.value = ''; error.value = '' }
function edit(link: Link) { editing.value = link.id; name.value = link.name; url.value = link.url; error.value = '' }
function submit() {
  try {
    const parsed = new URL(url.value.trim())
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Use an HTTP or HTTPS link.')
    if (!name.value.trim()) throw new Error('Give your link a name.')
    const link = { id: editing.value ?? crypto.randomUUID(), name: name.value.trim(), url: parsed.href }
    save(editing.value ? links.value.map(value => value.id === editing.value ? link : value) : [...links.value, link])
    cancel()
  } catch (cause) { error.value = cause instanceof Error ? cause.message : 'Check the link and try again.' }
}
</script>

<template>
  <div class="fp-stack">
    <p v-if="!links.length" class="fp-muted">Keep the places you return to close by.</p>
    <ul class="fp-list">
      <li v-for="link in visible" :key="link.id" class="fp-row">
        <a class="fp-link" :href="link.url" target="_blank" rel="noopener noreferrer">{{ link.name }}</a>
        <span v-if="!compact" class="fp-row"><button class="fp-button" type="button" :aria-label="`Edit ${link.name}`" @click="edit(link)">Edit</button><button class="fp-button" type="button" :aria-label="`Delete ${link.name}`" @click="save(links.filter(value => value.id !== link.id))">Delete</button></span>
      </li>
    </ul>
    <button v-if="compact" class="fp-button" type="button" data-panel-trigger @click="context.openPanel()">All links</button>
    <form v-else class="fp-stack" @submit.prevent="submit">
      <label class="fp-label">Link name<input v-model="name" class="fp-input" required maxlength="100" autocomplete="off" /></label>
      <label class="fp-label">URL<input v-model="url" class="fp-input" type="url" required placeholder="https://example.com" maxlength="2048" autocomplete="off" /></label>
      <p v-if="error" class="fp-error" role="alert">{{ error }}</p>
      <div class="fp-row"><button class="fp-button" type="submit">{{ editing ? 'Save link' : 'Add link' }}</button><button v-if="editing" class="fp-button" type="button" @click="cancel">Cancel</button></div>
    </form>
  </div>
</template>
