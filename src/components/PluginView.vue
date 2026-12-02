<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PluginRuntime } from '../plugins/runtime'
import type { Dispose, PanelAction, ViewKind } from '../plugins/sdk'

const props = defineProps<{ runtime: PluginRuntime; pluginId: string; kind: ViewKind; focusRequest?: number; onPanelActions?: (actions: PanelAction[]) => void }>()
const emit = defineEmits<{ focused: [request: number] }>()
// Capture this mount's callback so a leaving view cannot update its successor.
const publishActions = props.kind === 'panel' ? props.onPanelActions : undefined
const element = ref<HTMLElement>()
const error = ref('')
const loading = ref(true)
const controller = new AbortController()
let dispose: Dispose | undefined
let focusHandler: (() => void) | undefined
let focusPending = !!props.focusRequest
async function focusView() {
  if (!focusPending || !focusHandler) return
  await nextTick()
  if (!focusPending || controller.signal.aborted || !focusHandler) return
  const request = props.focusRequest
  focusPending = false
  focusHandler()
  if (request !== undefined) emit('focused', request)
}
watch(() => props.focusRequest, request => { focusPending = !!request; void focusView() })
onMounted(async () => {
  try {
    dispose = await props.runtime.mount(props.pluginId, props.kind, element.value!, controller.signal, message => {
      if (!controller.signal.aborted) { error.value = message; publishActions?.([]) }
    }, publishActions, handler => { focusHandler = handler; void focusView() })
  } catch (cause) {
    if (!controller.signal.aborted) {
      error.value = cause instanceof Error ? cause.message : 'This view could not be opened.'
      publishActions?.([])
    }
  } finally { loading.value = false }
})
onBeforeUnmount(() => { controller.abort(); dispose?.(); publishActions?.([]) })
</script>

<template>
  <div class="plugin-view fp-content" :data-plugin="pluginId">
    <p v-if="loading" class="fp-muted" role="status">Opening…</p>
    <p v-if="error" class="fp-error" role="status">{{ error }} Reopen this view to try again.</p>
    <div ref="element" />
  </div>
</template>
