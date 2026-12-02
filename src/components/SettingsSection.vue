<script setup lang="ts">
import AppIcon from './AppIcon.vue'

withDefaults(defineProps<{
  title: string
  description?: string
  headingLevel?: 'h3' | 'h4'
}>(), { headingLevel: 'h3' })
</script>

<template>
  <details class="settings-disclosure">
    <summary class="settings-summary">
      <component :is="headingLevel" class="settings-summary-copy">
        <span class="settings-title">{{ title }}</span>
        <span v-if="description" class="settings-description">{{ description }}</span>
      </component>
      <slot name="status" />
      <AppIcon class="settings-chevron" name="chevron" :size="16" />
    </summary>
    <div class="settings-content"><slot /></div>
  </details>
</template>

<style scoped>
.settings-disclosure { min-width: 0; border-bottom: 1px solid var(--line); }
.settings-disclosure:last-of-type { border-bottom: 0; }
.settings-summary { display: flex; align-items: center; gap: 10px; min-height: 56px; padding: 12px 0; cursor: pointer; list-style: none; }
.settings-summary::-webkit-details-marker { display: none; }
.settings-summary:hover .settings-title { color: white; }
.settings-summary-copy { flex: 1; min-width: 0; margin: 0; font: inherit; overflow-wrap: anywhere; }
.settings-title { margin: 0; color: var(--accent); font-size: 14px; font-weight: 500; line-height: 1.5; }
h4 .settings-title { color: #d8dfd9; }
.settings-description { display: block; margin-top: 2px; color: var(--muted); font-size: 11px; line-height: 1.5; }
.settings-chevron { flex-shrink: 0; transform: rotate(-90deg); }
.settings-disclosure[open] > .settings-summary .settings-chevron { transform: rotate(0); }
.settings-content { padding-bottom: 16px; }
</style>
