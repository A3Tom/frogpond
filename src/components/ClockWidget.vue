<script setup lang="ts">
import type { Settings } from '../types'
defineProps<{ time: string; period: string; dateLabel: string; greeting: string; settings: Settings }>()
</script>

<template>
  <section class="clock-widget" :class="{ 'clock-widget--upper': settings.clockPosition === 'upper' }" aria-label="Clock">
    <p class="clock-date">{{ dateLabel }}</p>
    <div class="clock-line">
      <time class="clock-time" :class="{ 'clock-time--seconds': settings.showSeconds }">{{ time }}</time>
      <span v-if="period" class="clock-period">{{ period }}</span>
    </div>
    <h1 v-if="settings.showGreeting" class="clock-greeting">{{ greeting }}<span v-if="settings.name">, {{ settings.name }}</span>.</h1>
    <slot />
  </section>
</template>
