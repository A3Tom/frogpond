<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { hotkeyFromEvent, parseHotkey } from '../plugins/hotkeys'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  id: string
  pluginName: string
  shortcut: string
  error?: string
  defaultShortcut?: string
  automatic?: boolean
}>()
const emit = defineEmits<{ update: [shortcut: string]; reset: [] }>()
const input = ref<HTMLInputElement>()
const container = ref<HTMLElement>()
const draft = ref(props.shortcut)
const recording = ref(false)
const candidate = ref('')
const error = ref('')
const saving = ref(false)

watch(() => props.shortcut, shortcut => { if (!recording.value) draft.value = shortcut })

function startRecording() {
  error.value = ''
  candidate.value = ''
  recording.value = true
  document.addEventListener('keydown', handleKey, true)
  document.addEventListener('pointerdown', outsideRecorder, true)
  window.addEventListener('blur', cancelRecording)
  input.value?.focus({ preventScroll: true })
}
function stopListening() {
  document.removeEventListener('keydown', handleKey, true)
  document.removeEventListener('pointerdown', outsideRecorder, true)
  window.removeEventListener('blur', cancelRecording)
}
function cancelRecording() {
  stopListening()
  recording.value = false
  candidate.value = ''
  draft.value = props.shortcut
  error.value = ''
}
onBeforeUnmount(stopListening)
function outsideRecorder(event: Event) {
  if (!container.value?.contains(event.target as Node | null)) cancelRecording()
}
async function cancelAndFocus() {
  cancelRecording()
  await nextTick()
  input.value?.focus()
}
function updateText(event: Event) {
  draft.value = (event.target as HTMLInputElement).value
  error.value = ''
}
function saveText() {
  if (recording.value) return
  const text = draft.value.trim()
  const parsed = text ? parseHotkey(text) : null
  if (text && !parsed) {
    error.value = 'Unsupported shortcut.'
    return
  }
  error.value = ''
  draft.value = parsed?.value ?? ''
  emit('update', draft.value)
}
async function confirmRecording() {
  if (!candidate.value) {
    error.value = 'Press a key first.'
    return
  }
  const shortcut = candidate.value
  saving.value = true
  emit('update', shortcut)
  await nextTick()
  saving.value = false
  if (!recording.value || candidate.value !== shortcut) return
  if (props.shortcut === shortcut) cancelRecording()
  else error.value = props.error || 'Could not save shortcut.'
}
async function resetShortcut() {
  error.value = ''
  emit('reset')
  await nextTick()
  draft.value = props.shortcut
}
function handleKey(event: KeyboardEvent) {
  if (!recording.value) {
    if (event.key === 'Enter' && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && !event.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      saveText()
    }
    return
  }
  // Tab remains available for navigation and abandons the unsaved recording.
  if (event.key === 'Tab') { cancelRecording(); return }
  event.preventDefault()
  event.stopImmediatePropagation()
  if (event.repeat || event.isComposing || saving.value) return
  if (event.key === 'Escape') { cancelRecording(); return }
  if (event.key === 'Enter' && (candidate.value || !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey)) {
    void confirmRecording()
    return
  }
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return
  candidate.value = hotkeyFromEvent(event) ?? ''
  error.value = candidate.value ? '' : 'Unsupported shortcut.'
}
function leaveRecorder(event: FocusEvent) {
  // Browser focus can briefly be empty during rendering; an outside click or window blur cancels separately.
  if (recording.value && event.relatedTarget && !container.value?.contains(event.relatedTarget as Node)) cancelRecording()
}
</script>

<template>
  <div ref="container" class="shortcut-setting" data-hotkey-input @focusout="leaveRecorder">
    <label :for="id" class="sr-only">{{ pluginName }} keyboard shortcut</label>
    <div class="shortcut-controls">
      <div class="shortcut-field">
        <input :id="id" ref="input" class="text-field" :class="{ 'shortcut-recording': recording }" :aria-label="`${pluginName} keyboard shortcut`" :aria-describedby="`${id}-status`" :aria-invalid="!!error" :value="recording ? candidate : draft" :readonly="recording" :placeholder="recording ? 'Press keys…' : defaultShortcut || 'Shortcut'" :title="recording ? 'Press keys, then Enter to save. Escape cancels.' : automatic ? (defaultShortcut && !shortcut ? `Automatic shortcut ${defaultShortcut} is in use` : 'Automatic shortcut') : 'Custom shortcut'" maxlength="80" autocomplete="off" spellcheck="false" @input="updateText" @change="saveText" @keydown="handleKey" />
        <kbd v-if="recording && candidate" class="shortcut-confirm" aria-hidden="true" title="Enter to save">↵</kbd>
      </div>
      <button class="icon-button shortcut-record" :class="{ 'shortcut-record--active': recording }" type="button" :aria-label="recording ? `Cancel recording ${pluginName} keyboard shortcut` : `Record ${pluginName} keyboard shortcut`" :aria-pressed="recording" :title="recording ? 'Cancel recording (Escape)' : 'Record shortcut'" :disabled="saving" @click="recording ? cancelAndFocus() : startRecording()"><AppIcon name="record" :size="18" /></button>
      <button v-if="!recording && automatic === false" class="icon-button" type="button" :aria-label="`Reset ${pluginName} keyboard shortcut to automatic`" title="Reset to automatic" @click="resetShortcut"><AppIcon name="refresh" :size="17" /></button>
    </div>
    <p :id="`${id}-status`" :class="error ? 'shortcut-error' : 'sr-only'" role="status">{{ error || (recording ? (candidate ? `${candidate}. Enter to save. Escape to cancel.` : 'Press keys, then Enter to save. Escape to cancel.') : '') }}</p>
  </div>
</template>

<style scoped>
.shortcut-setting { margin: 12px 0; }
.shortcut-controls { display: flex; align-items: center; gap: 6px; }
.shortcut-field { flex: 1; min-width: 0; position: relative; }
.shortcut-field input { width: 100%; }
.shortcut-field input[readonly] { padding-right: 32px; }
.shortcut-controls button { flex-shrink: 0; }
.shortcut-recording { border-color: var(--accent); }
.shortcut-record :deep(path) { fill: currentColor; stroke: none; }
.shortcut-record--active { color: #f2a29a; background: #f2a29a18; }
.shortcut-confirm { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); color: var(--muted); pointer-events: none; }
.shortcut-error { color: #f2c2a5; font-size: 12px; line-height: 1.6; margin: 7px 0; }
</style>
