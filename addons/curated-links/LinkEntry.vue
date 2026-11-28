<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { LinkItem } from './model'
import type { PageDetails } from './browser'
import EntryIcon from './EntryIcon.vue'

const props = defineProps<{ link: LinkItem; details?: PageDetails; managing: boolean; listName?: string; canDrag?: boolean }>()
defineEmits<{ edit: [] }>()
const failed = ref(false)
watch(() => props.details?.faviconUrl, () => { failed.value = false })
const label = computed(() => props.link.name || props.details?.title || props.link.url)
</script>

<template>
  <div class="cl-entry" :data-link-id="link.id">
    <a class="fp-link cl-link" :href="link.url" target="_blank" rel="noopener noreferrer" :title="`${label}\n${link.url}`" :aria-label="listName ? `${label}, in ${listName}` : undefined" :draggable="canDrag ?? false" aria-keyshortcuts="F2" @keydown.f2.stop.prevent="$emit('edit')">
      <img v-if="details?.faviconUrl && !failed" class="cl-favicon" :src="details.faviconUrl" alt="" width="16" height="16" draggable="false" @error="failed = true" />
      <EntryIcon v-else class="cl-favicon cl-placeholder" />
      <span class="cl-name">{{ label }}</span>
    </a>
    <button class="cl-text-button cl-edit-button" :class="{ 'cl-edit-visible': managing }" type="button" :aria-label="`Edit ${label}`" title="Edit link (F2)" @click="$emit('edit')">Edit</button>
  </div>
</template>

<style scoped>
[data-plugin="curated.links"] .cl-entry { display: flex; align-items: center; gap: 8px; min-width: 0; padding-inline: 4px; }
[data-plugin="curated.links"] .cl-entry:hover, [data-plugin="curated.links"] .cl-entry:focus-within { background: #ffffff09; }
[data-plugin="curated.links"] .cl-link { display: flex; flex: 1; align-items: center; gap: 8px; min-width: 0; min-height: 28px; padding: 4px 0; box-sizing: border-box; }
[data-plugin="curated.links"] .cl-link:hover { text-decoration: none; }
[data-plugin="curated.links"] .cl-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-plugin="curated.links"] .cl-favicon { width: 16px; height: 16px; flex: 0 0 16px; object-fit: contain; }
</style>
