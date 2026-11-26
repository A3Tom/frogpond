<script setup lang="ts">
import type { BackgroundPhoto } from '../services/photos'
import AppIcon from './AppIcon.vue'
import PanelShell from './PanelShell.vue'
defineProps<{ photo: BackgroundPhoto }>()
defineEmits<{ close: []; next: []; daily: [] }>()
</script>

<template>
  <PanelShell class="photo-panel" title="A closer look" eyebrow="YOUR DAILY ESCAPE" @close="$emit('close')">
    <img class="photo-preview" :src="photo.imageUrl" :alt="photo.title" />
    <div class="photo-copy">
      <p class="photo-country"><AppIcon name="pin" :size="14" /> {{ photo.country }}</p>
      <h3>{{ photo.location }}</h3>
      <p class="photo-description">{{ photo.description }}</p>
      <a class="photo-credit" :href="photo.creditUrl" target="_blank" rel="noopener noreferrer">Photography by {{ photo.photographer }} <AppIcon name="external" :size="13" /></a>
      <div class="photo-source-row">
        <a :href="photo.sourceUrl" target="_blank" rel="noopener noreferrer">View original photo <AppIcon name="external" :size="13" /></a>
        <span>{{ photo.license }}</span>
      </div>
    </div>
    <footer class="photo-actions">
      <button class="text-button" type="button" @click="$emit('daily')">Today’s photo</button>
      <button class="soft-button" type="button" @click="$emit('next')"><AppIcon name="refresh" :size="16" /> Another view</button>
    </footer>
  </PanelShell>
</template>
