<script setup lang="ts">
import { computed } from 'vue'
import type { Settings } from '../types'
import PanelShell from './PanelShell.vue'
import AppIcon from './AppIcon.vue'
import SettingsSection from './SettingsSection.vue'
const props = defineProps<{ settings: Settings }>()
const emit = defineEmits<{ close: []; update: [settings: Partial<Settings>] }>()
function updateText(event: Event) { emit('update', { name: (event.target as HTMLInputElement).value }) }
function updateOverlay(event: Event) { emit('update', { overlay: Number((event.target as HTMLInputElement).value) }) }
const toggles = [
  { key: 'showSeconds', label: 'Show seconds' },
  { key: 'showGreeting', label: 'Greeting' },
  { key: 'showQuote', label: 'A daily thought' },
  { key: 'showTodos', label: 'To-do lists' },
] as const
const iconOnlyToggles = [
  { key: 'customizeIconOnly', label: 'Customize icon only' },
  { key: 'locationIconOnly', label: 'Location icon only' },
  { key: 'todoIconOnly', label: 'To-do icon only' },
] as const
const allIconsOnly = computed(() => props.settings.frogpondIconOnly
  && iconOnlyToggles.every(toggle => props.settings[toggle.key]))
function toggleAllIconsOnly() {
  const iconOnly = !allIconsOnly.value
  emit('update', { frogpondIconOnly: iconOnly, customizeIconOnly: iconOnly, locationIconOnly: iconOnly, todoIconOnly: iconOnly })
}
</script>

<template>
  <PanelShell class="settings-panel" title="What's in yer pond" eyebrow="CUSTOMISE" @close="$emit('close')">
    <div class="settings-scroll">
      <SettingsSection class="app-settings" title="App settings" description="Name, clock, layout, and background">
        <div class="settings-section">
          <label class="field-label" for="your-name">What should we call you?</label>
          <input id="your-name" class="text-field" :value="settings.name" maxlength="40" placeholder="Your name" autocomplete="given-name" @change="updateText" />
        </div>
        <div class="settings-section">
          <p class="section-label"><AppIcon name="clock" :size="16" /> Clock</p>
          <div class="setting-row"><span>Time format</span><div class="segmented" aria-label="Time format"><button type="button" :aria-pressed="settings.clockFormat === '12'" @click="emit('update', { clockFormat: '12' })">12 hour</button><button type="button" :aria-pressed="settings.clockFormat === '24'" @click="emit('update', { clockFormat: '24' })">24 hour</button></div></div>
          <div class="setting-row"><span>Clock placement</span><div class="segmented" aria-label="Clock placement"><button type="button" :aria-pressed="settings.clockPosition === 'center'" @click="emit('update', { clockPosition: 'center' })">Center</button><button type="button" :aria-pressed="settings.clockPosition === 'upper'" @click="emit('update', { clockPosition: 'upper' })">Upper</button></div></div>
        </div>
        <div class="settings-section">
          <p class="section-label"><AppIcon name="settings" :size="16" /> Your layout</p>
          <div v-for="toggle in toggles" :key="toggle.key" class="setting-row">
            <label :for="toggle.key">{{ toggle.label }}</label>
            <button :id="toggle.key" class="toggle" type="button" role="switch" :aria-label="toggle.label" :aria-checked="settings[toggle.key]" @click="emit('update', { [toggle.key]: !settings[toggle.key] })"><span /></button>
          </div>
          <div class="setting-row"><span>List placement</span><div class="segmented" aria-label="List placement"><button type="button" :aria-pressed="settings.todoPosition === 'left'" @click="emit('update', { todoPosition: 'left' })">Left</button><button type="button" :aria-pressed="settings.todoPosition === 'right'" @click="emit('update', { todoPosition: 'right' })">Right</button></div></div>
          <div class="setting-row">
            <label for="allIconsOnly">All icons only</label>
            <button id="allIconsOnly" class="toggle" type="button" role="switch" aria-label="All icons only" :aria-checked="allIconsOnly" @click="toggleAllIconsOnly"><span /></button>
          </div>
          <div v-for="toggle in iconOnlyToggles" :key="toggle.key" class="setting-row">
            <label :for="toggle.key">{{ toggle.label }}</label>
            <button :id="toggle.key" class="toggle" type="button" role="switch" :aria-label="toggle.label" :aria-checked="settings[toggle.key]" @click="emit('update', { [toggle.key]: !settings[toggle.key] })"><span /></button>
          </div>
        </div>
        <div class="settings-section">
          <label class="section-label" for="photo-shade"><AppIcon name="sun" :size="16" /> Background shade <span class="range-value">{{ Math.round(settings.overlay * 100) }}%</span></label>
          <input id="photo-shade" class="shade-range" type="range" min="0" max="0.7" step="0.01" :value="settings.overlay" @input="updateOverlay" />
          <div class="range-labels"><span>Brighter</span><span>Darker</span></div>
        </div>
      </SettingsSection>
      <slot />
    </div>
  </PanelShell>
</template>
