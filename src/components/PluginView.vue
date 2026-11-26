<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { PluginRuntime } from '../plugins/runtime'
import type { Dispose, ViewKind } from '../plugins/sdk'

const props = defineProps<{ runtime: PluginRuntime; pluginId: string; kind: ViewKind }>()
const element = ref<HTMLElement>()
const error = ref('')
const loading = ref(true)
const controller = new AbortController()
let dispose: Dispose | undefined
onMounted(async () => {
  try {
    dispose = await props.runtime.mount(props.pluginId, props.kind, element.value!, controller.signal, message => { error.value = message })
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : 'This view could not be opened.'
  } finally { loading.value = false }
})
onBeforeUnmount(() => { controller.abort(); dispose?.() })
</script>

<template>
  <div class="plugin-view fp-content" :data-plugin="pluginId">
    <p v-if="loading" class="fp-muted" role="status">Opening…</p>
    <p v-if="error" class="fp-error" role="status">{{ error }} Reopen this view to try again.</p>
    <div ref="element" />
  </div>
</template>
