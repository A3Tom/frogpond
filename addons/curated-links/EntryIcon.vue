<script setup lang="ts">
defineProps<{ kind?: 'link' | 'list' }>()
</script>

<template>
  <svg class="cl-entry-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path v-if="kind === 'list'" d="M3 7V5.5A1.5 1.5 0 0 1 4.5 4H10l2 3h7.5A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5V7Z" />
    <template v-else>
      <path d="M13.5 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5L13.5 3Z" />
      <path d="M13 3v6h6M8.5 13h7M8.5 16.5h5" />
    </template>
  </svg>
</template>

<style scoped>
[data-plugin="curated.links"] .cl-entry-icon { width: 16px; height: 16px; flex: 0 0 16px; opacity: .6; }
</style>
