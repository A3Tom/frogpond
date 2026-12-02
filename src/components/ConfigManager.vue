<script setup lang="ts">
import SettingsSection from './SettingsSection.vue'
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import {
  createConfigManifest, parseConfigManifest, summarizeConfigManifest,
  type ConfigManifest,
} from '../services/configManifest'
import type { Workspace } from '../types'

const props = defineProps<{
  workspace: Workspace
  installedPackageIds: string[]
  applyManifest: (manifest: ConfigManifest, signal: AbortSignal) => Promise<void>
}>()
const fileInput = ref<HTMLInputElement>()
const importButton = ref<HTMLButtonElement>()
const pending = shallowRef<ConfigManifest | null>(null)
const summary = computed(() => pending.value ? summarizeConfigManifest(pending.value, props.installedPackageIds) : null)
const summaryText = computed(() => summary.value ? [
  [summary.value.listCount, 'list'], [summary.value.taskCount, 'task'],
  [summary.value.pluginCount, 'plugin'], [summary.value.connectionCount, 'connection'],
].map(([count, label]) => `${count} ${label}${count === 1 ? '' : 's'}`).join(' · ') : '')
const filename = ref('')
const error = ref('')
const notice = ref('')
const reading = ref(false)
const applying = ref(false)
let reader: FileReader | undefined
let importController: AbortController | undefined
let generation = 0
let disposed = false

function message(cause: unknown) {
  return cause instanceof Error ? cause.message : 'The configuration could not be read. Please try again.'
}
function exportManifest() {
  error.value = ''; notice.value = ''
  let url: string | undefined
  let link: HTMLAnchorElement | undefined
  try {
    const contents = createConfigManifest(props.workspace)
    url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }))
    link = document.createElement('a')
    link.href = url
    link.download = `frogpond-config-${new Date().toISOString().slice(0, 10)}.json`
    document.body.append(link)
    link.click()
    notice.value = 'Manifest exported. Keep this file to restore your configuration.'
    // Give the browser time to begin the download before releasing its URL.
    const downloadUrl = url
    const revoke = URL.revokeObjectURL.bind(URL)
    window.setTimeout(() => revoke(downloadUrl), 1_000)
    url = undefined
  } catch (cause) { error.value = message(cause) }
  finally { link?.remove(); if (url) URL.revokeObjectURL(url) }
}
function chooseManifest(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const current = ++generation
  reader?.abort()
  pending.value = null; filename.value = ''; error.value = ''; notice.value = ''
  if (file.size > 10 * 1024 * 1024) {
    reading.value = false
    error.value = 'This file is too large. Choose a Frogpond JSON manifest smaller than 10 MB.'
    return
  }
  reading.value = true
  const fileReader = new FileReader()
  reader = fileReader
  fileReader.onload = () => {
    if (disposed || current !== generation) return
    reading.value = false
    try {
      pending.value = parseConfigManifest(String(fileReader.result))
      filename.value = file.name
    } catch (cause) { error.value = message(cause) }
  }
  fileReader.onerror = () => {
    if (disposed || current !== generation) return
    reading.value = false
    error.value = 'This file could not be opened. Please choose it again.'
  }
  fileReader.readAsText(file)
}
function cancelImport() {
  pending.value = null; filename.value = ''; error.value = ''
  importButton.value?.focus()
}
async function importManifest() {
  if (!pending.value || applying.value) return
  applying.value = true; error.value = ''
  importController = new AbortController()
  try {
    await props.applyManifest(pending.value, importController.signal)
  } catch (cause) { if (!disposed) error.value = message(cause) }
  finally { if (!disposed) applying.value = false }
}
onBeforeUnmount(() => { disposed = true; generation++; reader?.abort(); importController?.abort() })
</script>

<template>
  <SettingsSection class="config-manager" title="Configuration" description="Export or import your saved setup" :aria-busy="reading || applying">
    <p class="fp-muted">Save settings, to-do lists, plugin preferences and data, and connection setup in one JSON manifest.</p>
    <p class="fp-muted config-details">Tokens, passwords, cached results, and installed package files are excluded. Connections need reconnecting after import.</p>
    <div class="config-actions">
      <button class="soft-button" type="button" :disabled="applying" @click="exportManifest">Export manifest</button>
      <button ref="importButton" class="soft-button" type="button" :disabled="reading || applying" @click="fileInput?.click()">Import manifest</button>
      <input ref="fileInput" class="sr-only" type="file" accept=".json,application/json" aria-label="Choose configuration manifest" tabindex="-1" :disabled="applying" @change="chooseManifest" />
    </div>
    <p v-if="reading" class="fp-muted config-feedback" role="status">Reading manifest…</p>
    <div v-if="summary" class="config-preview" aria-labelledby="import-heading">
      <h4 id="import-heading">Import {{ filename }}</h4>
      <p class="fp-muted">{{ summaryText }}</p>
      <p v-if="summary.missingPackageIds.length" class="fp-muted">Install these packages separately to use their saved configuration: {{ summary.missingPackageIds.join(', ') }}.</p>
      <p class="config-replace-note">This replaces your current settings, lists, plugin data, and connections. Export first to keep a backup. This tab will reload.</p>
      <div class="config-actions">
        <button class="danger-button" type="button" :disabled="applying" @click="importManifest">{{ applying ? 'Importing…' : 'Replace current configuration' }}</button>
        <button class="text-button" type="button" :disabled="applying" @click="cancelImport">Cancel</button>
      </div>
    </div>
    <p v-if="error" class="fp-error config-feedback" role="alert">{{ error }}</p>
    <p v-if="notice" class="fp-muted config-feedback" role="status">{{ notice }}</p>
  </SettingsSection>
</template>

<style scoped>
.config-details { margin-top: 8px; }
.config-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 12px; }
.config-actions button { max-width: 100%; white-space: normal; text-align: left; }
.config-preview { margin-top: 15px; padding: 12px; border: 1px solid var(--line); border-radius: 8px; overflow-wrap: anywhere; }
.config-preview h4 { margin: 0 0 8px; font-size: 14px; font-weight: 500; }
.config-preview > p + p { margin-top: 8px; }
.config-replace-note { font-size: 12px; line-height: 1.6; }
.config-feedback { margin-top: 10px; }
</style>
