<script setup lang="ts">
import { computed } from 'vue'
import type { InstalledPlugin, PluginPreferences } from '../plugins/sdk'
import { getHotbarPlugins, getPluginHotkeys } from '../plugins/hotbar'
import AppIcon from './AppIcon.vue'
import SettingsSection from './SettingsSection.vue'
import ShortcutInput from './ShortcutInput.vue'

const props = defineProps<{
  plugins: InstalledPlugin[]
  preferences: Record<string, PluginPreferences>
  issues: Record<string, string>
}>()
const emit = defineEmits<{
  update: [id: string, patch: Partial<PluginPreferences>]
  reorder: [fromId: string, toId: string]
}>()
const pinned = computed(() => getHotbarPlugins(props.plugins, props.preferences))
const hotkeys = computed(() => getPluginHotkeys(props.plugins, props.preferences))
const available = computed(() => props.plugins.filter(plugin => plugin.views.panel
  && props.preferences[plugin.id]?.enabled && !props.preferences[plugin.id]?.hidden
  && props.preferences[plugin.id]?.showInHotbar === false))
const items = computed(() => [...pinned.value, ...available.value])
function move(id: string, offset: number) {
  const index = pinned.value.findIndex(plugin => plugin.id === id)
  const target = pinned.value[index + offset]
  if (target) emit('reorder', id, target.id)
}
function defaultShortcut(id: string) {
  const index = pinned.value.findIndex(plugin => plugin.id === id)
  return index < 0 ? '' : '1234567890'[index] ?? ''
}
</script>

<template>
  <SettingsSection class="hotbar-settings" title="Plugin hotbar" :description="`${pinned.length} ${pinned.length === 1 ? 'item' : 'items'} · icons, order, and shortcuts`">
    <p class="hotbar-note">Choose which enabled plugins appear at the bottom of the page. Move them here or drag their icons in the hotbar.</p>
    <p class="hotbar-note">Automatic shortcuts follow the order: 1–9, then 0. Custom shortcuts stay with their plugin and take priority over automatic numbers.</p>
    <p v-if="!items.length" class="hotbar-note">Enable a plugin with a panel in Plugins below to add it here.</p>
    <div v-for="plugin in items" :key="plugin.id" class="hotbar-item" :data-hotbar-plugin-id="plugin.id">
      <div class="setting-row hotbar-item-heading">
        <label :for="`hotbar-${plugin.id}`" class="hotbar-item-name"><AppIcon :name="plugin.icon ?? 'info'" :size="18" /><span>{{ plugin.name }}</span></label>
        <button :id="`hotbar-${plugin.id}`" class="toggle" type="button" role="switch" :aria-label="`Show ${plugin.name} in hotbar`" :aria-checked="preferences[plugin.id]?.showInHotbar !== false" @click="emit('update', plugin.id, { showInHotbar: preferences[plugin.id]?.showInHotbar === false })"><span /></button>
      </div>
      <template v-if="preferences[plugin.id]?.showInHotbar !== false">
        <div class="hotbar-order">
          <span class="hotbar-note">Position {{ pinned.findIndex(item => item.id === plugin.id) + 1 }}</span>
          <button class="text-button" type="button" :aria-label="`Move ${plugin.name} earlier`" :disabled="pinned[0]?.id === plugin.id" @click="move(plugin.id, -1)">Move earlier</button>
          <button class="text-button" type="button" :aria-label="`Move ${plugin.name} later`" :disabled="pinned.at(-1)?.id === plugin.id" @click="move(plugin.id, 1)">Move later</button>
        </div>
        <ShortcutInput :id="`hotbar-shortcut-${plugin.id}`" :plugin-name="plugin.name" :shortcut="hotkeys[plugin.id] ?? ''" :default-shortcut="defaultShortcut(plugin.id)" :automatic="preferences[plugin.id]?.hotkey === undefined" :error="issues[plugin.id]" @update="emit('update', plugin.id, { hotkey: $event })" @reset="emit('update', plugin.id, { hotkey: undefined })" />
      </template>
      <p v-else class="hotbar-note">The plugin stays enabled. Its widget and saved data are kept.</p>
      <p v-if="issues[plugin.id]" class="hotbar-error" role="status">{{ issues[plugin.id] }}</p>
    </div>
  </SettingsSection>
</template>

<style scoped>
.hotbar-note { margin: 5px 0 9px; color: var(--muted); font-size: 12px; line-height: 1.6; }
.hotbar-item { padding: 13px 0 3px; border-top: 1px solid var(--line); }
.hotbar-item-heading { gap: 12px; padding-top: 0; }
.hotbar-item-name { display: flex; align-items: center; gap: 9px; min-width: 0; overflow-wrap: anywhere; }
.hotbar-item-name svg { flex-shrink: 0; }
.hotbar-order { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.hotbar-order > span { margin: 0 auto 0 0; }
.hotbar-order > button { min-height: 32px; font-size: 12px; }
.hotbar-order > button:disabled { opacity: .35; cursor: default; }
.hotbar-error { color: #f2c2a5; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
</style>
