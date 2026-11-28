<script setup lang="ts">
import { nextTick, ref, useId, watch } from 'vue'
import InlineLinkEditor from './InlineLinkEditor.vue'

const props = defineProps<{ kind: 'choose' | 'link' | 'list'; label: string; error: string }>()
const emit = defineEmits<{ choose: [kind: 'link' | 'list']; save: [value: string]; cancel: [] }>()
const draft = defineModel<string>({ default: '' })
const choices = ref<HTMLElement>()
const errorId = useId()
watch(() => props.kind, kind => {
  if (kind === 'choose') void nextTick(() => choices.value?.querySelector<HTMLButtonElement>('button')?.focus())
}, { immediate: true })

function navigate(event: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
  const buttons = [...(choices.value?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
  if (!buttons.length) return
  event.preventDefault()
  const current = buttons.findIndex(button => button === document.activeElement)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : (current + (['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1) + buttons.length) % buttons.length
  buttons[next]?.focus()
}
</script>

<template>
  <div class="cl-draft-row">
    <div v-if="kind === 'choose'" ref="choices" class="cl-add-choices" role="group" :aria-label="label" @keydown="navigate" @keydown.esc.stop.prevent="emit('cancel')">
      <button class="cl-text-button" type="button" @click="emit('choose', 'link')">New link</button>
      <button class="cl-text-button" type="button" @click="emit('choose', 'list')">New list</button>
    </div>
    <InlineLinkEditor v-else v-model="draft" :kind="kind" :label="label" :described-by="error ? errorId : undefined" @save="emit('save', $event)" @cancel="emit('cancel')" />
    <p v-if="error" :id="errorId" class="fp-error cl-inline-error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
[data-plugin="curated.links"] .cl-draft-row { min-width: 0; }
[data-plugin="curated.links"] .cl-add-choices { display: flex; align-items: center; flex-wrap: wrap; gap: 14px; min-height: 28px; padding-inline: 4px; background: #ffffff09; }
[data-plugin="curated.links"] .cl-inline-error { margin: 3px 0 5px 28px; font-size: 12px; overflow-wrap: anywhere; }
</style>
