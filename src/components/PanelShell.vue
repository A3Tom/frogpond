<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import type { PanelAction } from '../plugins/sdk'
defineProps<{ title: string; eyebrow?: string; actions?: PanelAction[]; chromeless?: boolean }>()
defineEmits<{ close: [] }>()
</script>

<template>
  <section class="panel-shell" role="dialog" :aria-label="title" @keydown.esc.stop="$emit('close')">
    <header v-if="!chromeless" class="panel-header">
      <div>
        <p v-if="eyebrow" class="eyebrow">{{ eyebrow }}</p>
        <h2>{{ title }}</h2>
      </div>
      <div class="panel-header-actions">
        <button v-for="action in actions" :key="action.id" class="icon-button panel-action" type="button" :aria-label="action.label" :title="action.label" :disabled="action.disabled" @click="action.onClick()"><AppIcon :name="action.icon" :size="19" /></button>
        <button class="icon-button panel-close" type="button" :aria-label="`Close ${title.toLowerCase()}`" @click="$emit('close')"><AppIcon name="close" :size="19" /></button>
      </div>
    </header>
    <slot />
  </section>
</template>
