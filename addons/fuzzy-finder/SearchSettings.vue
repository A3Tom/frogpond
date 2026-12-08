<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import type { Json, PluginContext } from '../../src/plugins/sdk'
import { emptyPreferences, providerShorthand, readPreferences, type FinderPreferences } from './model'

const props = defineProps<{ context: PluginContext }>()
const preferences = shallowRef<FinderPreferences>(emptyPreferences())
const error = ref('')
const providers = ref(props.context.search?.list() ?? [])
const available = computed(() => !!props.context.search)
function restore() {
  try { preferences.value = readPreferences(props.context.storage.read<Json>(emptyPreferences())); error.value = '' }
  catch (cause) { error.value = cause instanceof Error ? cause.message : 'Search settings could not be read.' }
}
restore()
const unsubscribe = props.context.storage.subscribe(restore)
const unsubscribeSearch = props.context.search?.subscribe(() => { providers.value = props.context.search?.list() ?? [] })
onBeforeUnmount(() => { unsubscribe(); unsubscribeSearch?.() })
function toggleProvider(id: string) {
  if (error.value) return
  try {
    const latest = readPreferences(props.context.storage.read<Json>(emptyPreferences()))
    const disabled = new Set(latest.disabledProviderIds)
    if (disabled.has(id)) disabled.delete(id)
    else disabled.add(id)
    props.context.storage.write({ ...latest, disabledProviderIds: [...disabled] })
  } catch (cause) { error.value = cause instanceof Error ? cause.message : 'Search settings could not be saved.' }
}
</script>

<template>
  <div class="fp-stack fuzzy-settings">
    <p class="fp-muted">Choose which enabled plugins Fuzzy Find searches. Turning one off here keeps its own panel and widgets available.</p>
    <p v-if="error" class="fp-error" role="alert">{{ error }}</p>
    <p v-if="!available" class="fp-error">Update Frogpond to use shared plugin search.</p>
    <p v-else-if="!providers.length" class="fp-muted">Enable a searchable plugin, such as Links or Repositories, in Customize.</p>
    <label v-for="provider in providers" :key="provider.id" class="fp-row fuzzy-provider">
      <span>{{ provider.name }} <code class="fp-muted">/{{ providerShorthand(provider.id) }}</code></span>
      <input type="checkbox" :aria-label="`Search ${provider.name}`" :checked="!preferences.disabledProviderIds.includes(provider.id)" :disabled="!!error" @change="toggleProvider(provider.id)" />
    </label>
    <p class="fp-muted">Set the keyboard shortcut and always-visible search box in this plugin’s Customize controls.</p>
  </div>
</template>

<style>
[data-plugin="fuzzy.finder"] .fuzzy-provider { justify-content: space-between; gap: 1rem; }
[data-plugin="fuzzy.finder"] .fuzzy-provider code { overflow-wrap: anywhere; }
[data-plugin="fuzzy.finder"] .fuzzy-provider input { accent-color: var(--accent); width: 1rem; height: 1rem; }
</style>
