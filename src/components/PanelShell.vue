<script setup lang="ts">
import AppIcon from './AppIcon.vue'
defineProps<{ title: string; eyebrow?: string }>()
defineEmits<{ close: [] }>()
</script>

<template>
  <section class="panel-shell" role="dialog" :aria-label="title" @keydown.esc.stop="$emit('close')">
    <header class="panel-header">
      <div>
        <p v-if="eyebrow" class="eyebrow">{{ eyebrow }}</p>
        <h2>{{ title }}</h2>
      </div>
      <button class="icon-button panel-close" type="button" :aria-label="`Close ${title.toLowerCase()}`" @click="$emit('close')"><AppIcon name="close" :size="19" /></button>
    </header>
    <slot />
  </section>
</template>
