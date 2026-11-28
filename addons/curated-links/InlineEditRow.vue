<script setup lang="ts">
import { computed, onMounted, ref, useId } from 'vue'
import EntryIcon from './EntryIcon.vue'

const props = defineProps<{ kind: 'link' | 'list'; choices: { id: string; label: string }[]; error: string }>()
const emit = defineEmits<{ save: []; cancel: []; delete: [] }>()
const name = defineModel<string>('name', { required: true })
const url = defineModel<string>('url', { required: true })
const parentId = defineModel<string>('parentId', { required: true })
const input = ref<HTMLInputElement>()
const composing = ref(false)
const hintId = useId()
const errorId = useId()
const description = computed(() => [hintId, props.error ? errorId : ''].filter(Boolean).join(' '))

onMounted(() => {
  input.value?.focus()
  input.value?.select()
})

function keydown(event: KeyboardEvent) {
  if (event.isComposing || composing.value) {
    if (event.key === 'Enter') event.preventDefault()
    if (event.key === 'Escape') event.stopPropagation()
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    emit('cancel')
  } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
    event.preventDefault()
    emit('save')
  }
}
</script>

<template>
  <form class="cl-edit-row" :aria-label="`Edit ${kind}`" novalidate @submit.prevent="!composing && emit('save')" @keydown="keydown" @compositionstart="composing = true" @compositionend="composing = false">
    <EntryIcon :kind="kind" class="cl-edit-icon" />
    <label class="cl-edit-name">
      <span class="cl-visually-hidden">{{ kind === 'link' ? 'Display name (optional)' : 'List name' }}</span>
      <input ref="input" v-model="name" class="fp-input cl-edit-input" type="text" :aria-describedby="description" :aria-invalid="error ? true : undefined" :placeholder="kind === 'link' ? 'Display name (optional)' : 'List name'" maxlength="100" autocomplete="off" />
    </label>
    <label v-if="kind === 'link'" class="cl-edit-address">
      <span class="cl-visually-hidden">Link address</span>
      <input v-model="url" class="fp-input cl-edit-input" type="text" :aria-describedby="description" :aria-invalid="error ? true : undefined" placeholder="example.com" maxlength="4096" autocomplete="off" spellcheck="false" />
    </label>
    <button class="cl-edit-action cl-edit-save" type="submit" aria-label="Save changes" title="Save changes (Enter)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3 3 7-7" /></svg></button>
    <button class="cl-edit-action cl-edit-cancel" type="button" aria-label="Cancel editing" title="Cancel editing (Escape)" @click="emit('cancel')"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" /></svg></button>
    <p v-if="error" :id="errorId" class="fp-error cl-edit-error" role="alert">{{ error }}</p>
    <span :id="hintId" class="cl-visually-hidden">Enter to save · Escape to cancel{{ kind === 'link' ? ' · Leave the display name blank to use the page title or address' : '' }}</span>
    <details class="cl-edit-options">
      <summary>Move or delete</summary>
      <div class="cl-edit-options-content">
        <label class="fp-label">{{ kind === 'link' ? 'List' : 'Parent list' }}
          <select v-model="parentId" class="fp-input" :aria-describedby="error ? errorId : undefined">
            <option value="">{{ kind === 'link' ? 'Quick links' : 'Top level' }}</option>
            <option v-for="choice in choices" :key="choice.id" :value="choice.id">{{ choice.label }}</option>
          </select>
        </label>
        <button class="cl-text-button" type="button" @click="emit('delete')">Delete {{ kind }}</button>
        <p v-if="kind === 'list'" class="fp-muted">Deleting a list moves its links and nested lists to its parent.</p>
      </div>
    </details>
  </form>
</template>

<style scoped>
[data-plugin="curated.links"] .cl-edit-row { display: grid; grid-template-columns: 20px minmax(0, 1fr) 24px 24px; gap: 4px; align-items: center; min-width: 0; margin-block: 2px 6px; padding: 3px 4px; background: #ffffff09; }
[data-plugin="curated.links"] .cl-edit-icon { grid-column: 1; grid-row: 1; }
[data-plugin="curated.links"] .cl-edit-name { grid-column: 2; grid-row: 1; min-width: 0; }
[data-plugin="curated.links"] .cl-edit-input { box-sizing: border-box; width: 100%; min-width: 0; padding: 2px 4px; border: 1px solid var(--line); border-radius: 0; background: #ffffff08; font: inherit; font-size: 13px; line-height: 20px; }
[data-plugin="curated.links"] .cl-edit-input:focus { border-color: var(--accent); outline: 1px solid var(--accent); outline-offset: -1px; }
[data-plugin="curated.links"] .cl-edit-address { grid-column: 2 / -1; grid-row: 2; min-width: 0; }
[data-plugin="curated.links"] .cl-edit-address input { color: var(--muted); font-size: 12px; }
[data-plugin="curated.links"] .cl-edit-action { display: grid; place-items: center; flex: 0 0 24px; width: 24px; height: 26px; padding: 4px; background: transparent; color: var(--muted); border: 0; border-radius: 3px; }
[data-plugin="curated.links"] .cl-edit-save { grid-column: 3; grid-row: 1; }
[data-plugin="curated.links"] .cl-edit-cancel { grid-column: 4; grid-row: 1; }
[data-plugin="curated.links"] .cl-edit-action:hover { color: white; background: #ffffff12; }
[data-plugin="curated.links"] .cl-edit-action svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.5; }
[data-plugin="curated.links"] .cl-edit-options { grid-column: 2 / -1; min-width: 0; }
[data-plugin="curated.links"] .cl-edit-options summary { width: fit-content; color: var(--muted); font-size: 11px; cursor: pointer; }
[data-plugin="curated.links"] .cl-edit-options-content { display: flex; flex-direction: column; align-items: start; gap: 6px; padding-block: 8px 2px; }
[data-plugin="curated.links"] .cl-edit-options-content label, [data-plugin="curated.links"] select { width: 100%; min-width: 0; box-sizing: border-box; color-scheme: dark; }
[data-plugin="curated.links"] .cl-edit-options-content p, [data-plugin="curated.links"] .cl-edit-error { margin: 0; font-size: 12px; overflow-wrap: anywhere; }
[data-plugin="curated.links"] .cl-edit-error { grid-column: 2 / -1; }
[data-plugin="curated.links"] .cl-visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
</style>
