<script setup lang="ts">
import { computed, onMounted, ref, useId } from 'vue'
import EntryIcon from './EntryIcon.vue'

const props = defineProps<{ label: string; describedBy?: string; kind?: 'link' | 'list' }>()
const emit = defineEmits<{ save: [url: string]; cancel: [] }>()
const address = defineModel<string>({ default: '' })
const input = ref<HTMLInputElement>()
const composing = ref(false)
const hintId = useId()
const description = computed(() => [hintId, props.describedBy].filter(Boolean).join(' '))

onMounted(() => input.value?.focus())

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
  }
}

function submit() {
  if (!composing.value) emit('save', address.value)
}
</script>

<template>
  <form class="cl-inline-editor" @submit.prevent="submit">
    <EntryIcon :kind="kind" class="cl-inline-placeholder" />
    <input ref="input" v-model="address" class="cl-inline-input" type="text" :aria-label="label" :aria-describedby="description" :placeholder="kind === 'list' ? 'List name' : 'example.com'" :maxlength="kind === 'list' ? 100 : 4096" autocomplete="off" spellcheck="false" @keydown="keydown" @compositionstart="composing = true" @compositionend="composing = false" />
    <span :id="hintId" class="cl-inline-hint">Enter to save · Escape to cancel</span>
  </form>
</template>

<style scoped>
[data-plugin="curated.links"] .cl-inline-editor { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 28px; padding-inline: 4px; }
[data-plugin="curated.links"] .cl-inline-input { box-sizing: border-box; flex: 1; width: 100%; min-width: 0; padding: 2px 4px; color: inherit; background: #ffffff08; border: 1px solid var(--accent); border-radius: 0; font: inherit; font-size: 13px; line-height: 20px; }
[data-plugin="curated.links"] .cl-inline-input:focus-visible { outline: 1px solid var(--accent); outline-offset: 1px; }
[data-plugin="curated.links"] .cl-inline-hint { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
</style>
