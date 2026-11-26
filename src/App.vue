<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from './components/AppIcon.vue'
import ClockWidget from './components/ClockWidget.vue'
import PhotoBackground from './components/PhotoBackground.vue'
import PhotoDetails from './components/PhotoDetails.vue'
import TodoPanel from './components/TodoPanel.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import { useWorkspace } from './composables/useWorkspace'
import { useClock } from './composables/useClock'
import { getDailyPhoto, type BackgroundPhoto } from './services/photos'

const { state, storageError, updateSettings, resetPhotoOffset, nextPhoto } = useWorkspace()
const { now, time, period, dateLabel, greeting, dateKey } = useClock(() => state.settings)
const panel = ref<'photo' | 'todos' | 'settings' | null>(null)
const surface = ref<HTMLElement>()
let lastTrigger: HTMLElement | null = null
const fallback = ref<BackgroundPhoto | null>(null)
const dailyPhoto = computed(() => getDailyPhoto(now.value, state.photoDate === dateKey.value ? state.photoOffset : 0))
const photo = computed(() => fallback.value ?? dailyPhoto.value)
watch(() => dailyPhoto.value.id, () => { fallback.value = null })
watch(dateKey, () => resetPhotoOffset())
watch(() => state.settings.showTodos, (visible) => { if (!visible && panel.value === 'todos') closePanel() })
const remainingTasks = computed(() => state.lists.reduce((sum, list) => sum + list.tasks.filter(task => !task.completed).length, 0))
const thoughts = [
  'Make a little room for what matters.',
  'Small steps still take you somewhere.',
  'Let today unfold, one thing at a time.',
  'There is a little wonder in the everyday.',
  'A clear mind begins with a little space.',
  'Take a breath. You have time to begin.',
  'Find your own pace, and enjoy the view.',
]
const thought = computed(() => thoughts[Number(dateKey.value.replaceAll('-', '')) % thoughts.length])
async function togglePanel(name: NonNullable<typeof panel.value>, event: MouseEvent) {
  if (panel.value === name) { closePanel(); return }
  lastTrigger = event.currentTarget as HTMLElement
  panel.value = name
  await nextTick()
  surface.value?.querySelector<HTMLElement>('.panel-shell button')?.focus({ preventScroll: true })
}
function closePanel() {
  panel.value = null
  lastTrigger?.focus({ preventScroll: true })
}
function handlePointer(event: PointerEvent) {
  const target = event.target as HTMLElement
  if (panel.value && !target.closest('.panel-shell, [data-panel-trigger]')) panel.value = null
}
function handleKey(event: KeyboardEvent) { if (event.key === 'Escape' && panel.value) closePanel() }
function todaysPhoto() { state.photoOffset = 0; state.photoDate = dateKey.value }
onMounted(() => { document.addEventListener('pointerdown', handlePointer); document.addEventListener('keydown', handleKey) })
onBeforeUnmount(() => { document.removeEventListener('pointerdown', handlePointer); document.removeEventListener('keydown', handleKey) })
</script>

<template>
  <main ref="surface" class="new-tab" :class="{ 'todos-on-left': state.settings.todoPosition === 'left' }">
    <PhotoBackground :photo="dailyPhoto" :overlay="state.settings.overlay" @fallback="fallback = $event" />
    <header class="page-header">
      <div class="wordmark" aria-label="Frogpond"><AppIcon name="leaf" :size="23" /><span>frogpond</span></div>
      <button class="customize-button chrome-button" type="button" aria-controls="settings-panel" :aria-expanded="panel === 'settings'" data-panel-trigger @click="togglePanel('settings', $event)"><AppIcon name="settings" :size="19" /><span>Customize</span></button>
    </header>

    <ClockWidget :time="time" :period="period" :date-label="dateLabel" :greeting="greeting" :settings="state.settings" />

    <Transition name="panel"><PhotoDetails v-if="panel === 'photo'" id="photo-panel" :photo="photo" @close="closePanel" @next="nextPhoto" @daily="todaysPhoto" /></Transition>
    <Transition name="panel"><TodoPanel v-if="panel === 'todos' && state.settings.showTodos" id="todo-panel" @close="closePanel" /></Transition>
    <Transition name="panel"><SettingsPanel v-if="panel === 'settings'" id="settings-panel" :settings="state.settings" @close="closePanel" @update="updateSettings" /></Transition>

    <p v-if="storageError" class="storage-notice" role="status"><AppIcon name="info" :size="16" />{{ storageError }}</p>
    <footer class="page-footer">
      <button class="location-button chrome-button" type="button" aria-controls="photo-panel" :aria-expanded="panel === 'photo'" data-panel-trigger @click="togglePanel('photo', $event)"><AppIcon name="pin" :size="18" /><span><span class="location-name">{{ photo.location }}, {{ photo.country }}</span><span class="location-hint">About this place <AppIcon name="info" :size="12" /></span></span></button>
      <p v-if="state.settings.showQuote" class="daily-thought">{{ thought }}</p>
      <button v-if="state.settings.showTodos" class="todo-trigger chrome-button" type="button" aria-controls="todo-panel" :aria-expanded="panel === 'todos'" data-panel-trigger @click="togglePanel('todos', $event)"><AppIcon name="list" :size="18" /><span>To-do</span><span v-if="remainingTasks" class="todo-count">{{ remainingTasks > 99 ? '99+' : remainingTasks }}</span></button>
    </footer>
  </main>
</template>
