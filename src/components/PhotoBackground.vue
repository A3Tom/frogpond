<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { BackgroundPhoto } from '../services/photos'
import { fallbackPhoto } from '../services/photos'
const props = defineProps<{ photo: BackgroundPhoto; overlay: number }>()
const emit = defineEmits<{ fallback: [photo: BackgroundPhoto] }>()
const failed = ref(false)
const completelyFailed = ref(false)
const displayed = computed(() => failed.value ? fallbackPhoto : props.photo)
watch(() => props.photo.id, () => { failed.value = false; completelyFailed.value = false })
function handleError() {
  if (failed.value || props.photo.id === fallbackPhoto.id) completelyFailed.value = true
  else { failed.value = true; emit('fallback', fallbackPhoto) }
}
</script>

<template>
  <div class="landscape" aria-hidden="true">
    <Transition name="landscape-fade">
      <img v-if="!completelyFailed" :key="displayed.id" class="landscape-image" :src="displayed.imageUrl" alt="" fetchpriority="high" @error="handleError" />
    </Transition>
    <div class="landscape-shade" :style="{ backgroundColor: `rgba(5, 14, 12, ${overlay})` }" />
    <div class="landscape-vignette" />
  </div>
</template>
