<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { LinkItem } from './model'
import type { PageDetails } from './browser'
import EntryIcon from './EntryIcon.vue'

const props = withDefaults(defineProps<{ link: LinkItem; details?: PageDetails; managing: boolean; listName?: string; canDrag?: boolean; favourite?: boolean; openInNewTab?: boolean }>(), { openInNewTab: true })
defineEmits<{ edit: []; favourite: []; reorder: [event: KeyboardEvent] }>()
const failed = ref(false)
watch(() => props.details?.faviconUrl, () => { failed.value = false })
const label = computed(() => props.link.name || props.details?.title || props.link.url)
</script>

<template>
  <div class="cl-entry" :data-link-id="link.id">
    <a class="fp-link cl-link" :href="link.url" :target="openInNewTab ? '_blank' : '_self'" rel="noopener noreferrer" :title="`${label}\n${link.url}\nAlt+Up/Down to reorder`" :aria-label="listName ? `${label}, in ${listName}` : undefined" :draggable="canDrag ?? false" aria-keyshortcuts="F2 Alt+ArrowUp Alt+ArrowDown" @keydown="$emit('reorder', $event)" @keydown.f2.stop.prevent="$emit('edit')">
      <img v-if="details?.faviconUrl && !failed" class="cl-favicon" :src="details.faviconUrl" alt="" width="16" height="16" draggable="false" @error="failed = true" />
      <EntryIcon v-else class="cl-favicon cl-placeholder" />
      <span class="cl-name">{{ label }}</span>
    </a>
    <button class="cl-favourite-button" :class="{ 'cl-favourite-visible': managing || favourite }" type="button" :aria-label="`Favourite ${label}`" :aria-pressed="favourite ?? false" :title="favourite ? 'Remove from favourites' : 'Add to favourites'" @click="$emit('favourite')">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="m12 3 2.8 5.7 6.3.9-4.6 4.4 1.1 6.3-5.6-3-5.6 3 1.1-6.3L3 9.6l6.3-.9Z" /></svg>
    </button>
    <button v-if="managing" class="cl-text-button cl-edit-button" type="button" :aria-label="`Edit ${label}`" title="Edit link (F2)" @click="$emit('edit')">Edit</button>
  </div>
</template>

<style scoped>
[data-plugin="curated.links"] .cl-entry { display: flex; align-items: center; gap: 8px; min-width: 0; padding-inline: 4px; }
[data-plugin="curated.links"] .cl-entry:hover, [data-plugin="curated.links"] .cl-entry:focus-within { background: #ffffff09; }
[data-plugin="curated.links"] .cl-link { display: flex; flex: 1; align-items: center; gap: 8px; min-width: 0; min-height: 28px; padding: 4px 0; box-sizing: border-box; }
[data-plugin="curated.links"] .cl-link:hover { text-decoration: none; }
[data-plugin="curated.links"] .cl-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-plugin="curated.links"] .cl-favicon { width: 16px; height: 16px; flex: 0 0 16px; object-fit: contain; }
[data-plugin="curated.links"] .cl-favourite-button { display: grid; place-items: center; flex: 0 0 28px; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 3px; background: transparent; color: var(--muted); opacity: 0; pointer-events: none; }
[data-plugin="curated.links"] .cl-favourite-button path { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; }
[data-plugin="curated.links"] .cl-favourite-button[aria-pressed="true"] { color: var(--accent); }
[data-plugin="curated.links"] .cl-favourite-button[aria-pressed="true"] path { fill: currentColor; }
[data-plugin="curated.links"] .cl-favourite-button:hover { background: #ffffff12; color: white; }
[data-plugin="curated.links"] .cl-favourite-visible,
[data-plugin="curated.links"] .cl-entry:hover > .cl-favourite-button,
[data-plugin="curated.links"] .cl-entry:focus-within > .cl-favourite-button { opacity: 1; pointer-events: auto; }
@media (hover: none) {
  [data-plugin="curated.links"] .cl-favourite-button { opacity: 1; pointer-events: auto; }
}
</style>
