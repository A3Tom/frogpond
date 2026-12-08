<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import AppIcon from './components/AppIcon.vue'
import ClockWidget from './components/ClockWidget.vue'
import PhotoBackground from './components/PhotoBackground.vue'
import PhotoDetails from './components/PhotoDetails.vue'
import TodoPanel from './components/TodoPanel.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import PanelShell from './components/PanelShell.vue'
import PluginView from './components/PluginView.vue'
import PluginManager from './components/PluginManager.vue'
import HotbarSettings from './components/HotbarSettings.vue'
import ConnectionManager from './components/ConnectionManager.vue'
import ConfigManager from './components/ConfigManager.vue'
import { createPluginRuntime } from './plugins/runtime'
import { matchesHotkey, parseHotkey } from './plugins/hotkeys'
import { getHotbarPlugins, getPluginHotkeys, reorderHotbar } from './plugins/hotbar'
import type { PanelAction, Side } from './plugins/sdk'
import { useWorkspace } from './composables/useWorkspace'
import { useClock } from './composables/useClock'
import { useClockWidgetLayout } from './composables/useClockWidgetLayout'
import { getDailyPhoto, type BackgroundPhoto } from './services/photos'
import { applyConfigManifest, type ConfigManifest } from './services/configManifest'

const { state, storageError, updateSettings, resetPhotoOffset, nextPhoto } = useWorkspace()
const { now, time, period, dateLabel, greeting, dateKey } = useClock(() => state.settings)
type Panel = 'photo' | 'todos' | 'settings' | `plugin:${string}` | `configure:${string}`
const panel = ref<Panel | null>(null)
const panelFocusRequests = ref<Record<string, number>>({})
const widgetFocusRequest = shallowRef<{ pluginId: string; request: number }>()
let focusRevision = 0
function requestPanelFocus(id: string) {
  panelFocusRequests.value[id] = ++focusRevision
}
function consumePanelFocus(id: string, request: number) {
  if (panelFocusRequests.value[id] === request) delete panelFocusRequests.value[id]
}
function completeWidgetFocus(request: number, handled: boolean) {
  const current = widgetFocusRequest.value
  if (current?.request !== request) return
  widgetFocusRequest.value = undefined
  if (handled) panel.value = null
  else openPluginPanel(current.pluginId)
}
const panelActions = shallowRef<PanelAction[]>([])
const publishPanelActions = shallowRef<(actions: PanelAction[]) => void>(() => {})
let panelActionsRevision = 0
watch(panel, activePanel => {
  const revision = ++panelActionsRevision
  panelActions.value = []
  publishPanelActions.value = actions => {
    if (panel.value === activePanel && revision === panelActionsRevision) panelActions.value = actions
  }
}, { flush: 'sync' })
const plugins = createPluginRuntime()
const { plugins: installedPlugins, sources, preferences, issues, broker, error: pluginError } = plugins
const panelPlugin = computed(() => {
  if (!panel.value?.startsWith('plugin:') && !panel.value?.startsWith('configure:')) return undefined
  const id = panel.value.slice(panel.value.indexOf(':') + 1)
  return installedPlugins.value.find(plugin => plugin.id === id && preferences[id]?.enabled)
})
const pluginPanels = computed(() => installedPlugins.value.filter(plugin => preferences[plugin.id]?.enabled && plugin.views.panel))
const hotbarPlugins = computed(() => getHotbarPlugins(installedPlugins.value, preferences))
const pluginHotkeys = computed(() => getPluginHotkeys(installedPlugins.value, preferences))
function ariaShortcut(shortcut?: string) {
  if (!shortcut) return undefined
  return shortcut.startsWith('Mod+')
    ? `${shortcut.replace('Mod+', 'Control+')} ${shortcut.replace('Mod+', 'Meta+')}`
    : shortcut.replace('Ctrl+', 'Control+')
}
const draggedPluginId = ref<string | null>(null)
const dragTargetId = ref<string | null>(null)
function reorderHotbarPlugins(fromId: string, toId: string) {
  const current = hotbarPlugins.value.map(plugin => plugin.id)
  const reordered = reorderHotbar(current, fromId, toId)
  if (reordered.every((id, index) => id === current[index])) return
  reordered.forEach((id, hotbarPosition) => plugins.updatePreferences(id, { hotbarPosition }))
}
function startHotbarDrag(event: DragEvent, id: string) {
  draggedPluginId.value = id
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', id)
  }
}
function endHotbarDrag() { draggedPluginId.value = null; dragTargetId.value = null }
function dropHotbarPlugin(id: string) {
  if (draggedPluginId.value) reorderHotbarPlugins(draggedPluginId.value, id)
  endHotbarDrag()
}
const widgetPlugins = computed(() => installedPlugins.value.filter(plugin => preferences[plugin.id]?.enabled && preferences[plugin.id]?.widget && plugin.views.widget))
const clockWidgetPlugins = computed(() => widgetPlugins.value.filter(plugin => preferences[plugin.id]?.widgetSide === 'clock'))
const sideWidgetPlugins = computed(() => widgetPlugins.value.filter(plugin => preferences[plugin.id]?.widgetSide !== 'clock'))
const dialogPanel = computed(() => panel.value?.startsWith('plugin:') && panelPlugin.value?.views.panel?.presentation === 'dialog')
const focusedWidgetId = ref<string | null>(null)
const focusedDialogWidget = computed(() => panel.value ? undefined : widgetPlugins.value.find(plugin => plugin.id === focusedWidgetId.value && plugin.views.panel?.presentation === 'dialog'))
function syncFocusedWidget() {
  focusedWidgetId.value = document.activeElement?.closest<HTMLElement>('[data-dialog-widget]')?.dataset.dialogWidget ?? null
}
function deferWidgetFocus() { queueMicrotask(syncFocusedWidget) }
function dismissDialog() {
  if (dialogPanel.value) closePanel()
  else {
    if (document.activeElement?.closest('[data-dialog-widget]')) (document.activeElement as HTMLElement).blur()
    focusedWidgetId.value = null
  }
}
const widgetSides: Side[] = ['left', 'right']
watch(panelPlugin, (plugin) => { if (!plugin && (panel.value?.startsWith('plugin:') || panel.value?.startsWith('configure:'))) closePanel() })
const surface = ref<HTMLElement>()
useClockWidgetLayout(surface)
let lastTrigger: HTMLElement | null = null
const fallback = ref<BackgroundPhoto | null>(null)
const dailyPhoto = computed(() => getDailyPhoto(now.value, state.photoDate === dateKey.value ? state.photoOffset : 0))
const photo = computed(() => fallback.value ?? dailyPhoto.value)
watch(() => dailyPhoto.value.id, () => { fallback.value = null })
watch(dateKey, () => resetPhotoOffset())
watch(() => state.settings.showTodos, (visible) => { if (!visible && panel.value === 'todos') closePanel() })
const remainingTasks = computed(() => state.lists.reduce((sum, list) => sum + list.tasks.filter(task => !task.completed).length, 0))
const todoButtonLabel = computed(() => remainingTasks.value
  ? `To-do, ${remainingTasks.value} ${remainingTasks.value === 1 ? 'task' : 'tasks'} remaining` : 'To-do')
const locationButtonLabel = computed(() => `About this place: ${photo.value.location}, ${photo.value.country}`)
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
async function togglePanel(name: Panel, event?: Event) {
  widgetFocusRequest.value = undefined
  if (panel.value === name) { closePanel(); return }
  lastTrigger = (event?.currentTarget as HTMLElement | undefined) ?? (document.activeElement as HTMLElement | null)
  panel.value = name
  if (surface.value) surface.value.scrollTop = 0
  await nextTick()
  surface.value?.querySelector<HTMLElement>('.panel-shell .panel-close')?.focus({ preventScroll: true })
  if (name.startsWith('plugin:') && panel.value === name) requestPanelFocus(name.slice('plugin:'.length))
}
function openPluginPanel(id: string) {
  if (panel.value === `plugin:${id}`) requestPanelFocus(id)
  else void togglePanel(`plugin:${id}`)
}
function closePanel() {
  widgetFocusRequest.value = undefined
  panel.value = null
  const trigger = lastTrigger?.isConnected ? lastTrigger : surface.value?.querySelector<HTMLElement>('.customize-button')
  trigger?.focus({ preventScroll: true })
}
function handlePointer(event: PointerEvent) {
  const target = event.target as HTMLElement
  if (panel.value && !target.closest('.panel-shell, [data-panel-trigger]')) panel.value = null
}
function handleKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return
  if (event.key === 'Escape' && panel.value) { closePanel(); return }
  if (event.key === 'Escape' && focusedDialogWidget.value) { dismissDialog(); return }
  if ((event.target as Element | null)?.closest?.('[data-hotkey-input]')) return
  const target = event.target instanceof Element ? event.target : null
  const plugin = pluginPanels.value.find(item => {
    const shortcut = pluginHotkeys.value[item.id] ?? ''
    if (!matchesHotkey(event, shortcut)) return false
    const parsed = parseHotkey(shortcut)!
    if (!parsed.ctrl && !parsed.alt && !parsed.meta && !parsed.mod) {
      // Preserve typing and selection inside native and plugin-owned editors.
      if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"], [role="slider"], [role="spinbutton"], [role="combobox"], [role="listbox"], [role="menu"], [role="tree"]')) return false
      // Buttons and links still accept their usual activation and navigation keys.
      if (['Space', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(parsed.key)
        && target?.closest('button, a[href], summary, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"]')) return false
    }
    return true
  })
  if (!plugin) return
  event.preventDefault()
  if (preferences[plugin.id]?.widget && plugin.views.widget) {
    widgetFocusRequest.value = { pluginId: plugin.id, request: ++focusRevision }
  } else openPluginPanel(plugin.id)
}
function todaysPhoto() { state.photoOffset = 0; state.photoDate = dateKey.value }
async function importConfiguration(manifest: ConfigManifest, signal: AbortSignal) {
  await applyConfigManifest(manifest, signal)
  window.location.reload()
}
plugins.setPanelHandler(openPluginPanel)
onMounted(() => {
  document.addEventListener('pointerdown', handlePointer); document.addEventListener('keydown', handleKey)
  // Catalog and optional packages follow the baseline render; no addition delays the clock.
  void plugins.initialize()
})
onBeforeUnmount(() => { document.removeEventListener('pointerdown', handlePointer); document.removeEventListener('keydown', handleKey); plugins.dispose() })
</script>

<template>
  <main ref="surface" class="new-tab" :class="{ 'todos-on-left': state.settings.todoPosition === 'left', 'new-tab--clock-search': focusedDialogWidget && preferences[focusedDialogWidget.id]?.widgetSide === 'clock', 'new-tab--side-search': focusedDialogWidget && preferences[focusedDialogWidget.id]?.widgetSide !== 'clock' }" @focusin="syncFocusedWidget" @focusout="deferWidgetFocus">
    <PhotoBackground :photo="dailyPhoto" :overlay="state.settings.overlay" @fallback="fallback = $event" />
    <header class="page-header">
      <div class="wordmark" role="img" aria-label="Frogpond" title="Frogpond"><AppIcon name="leaf" :size="24" /><span v-if="!state.settings.frogpondIconOnly">frogpond</span></div>
      <button class="customize-button chrome-button chrome-button--right" :class="{ 'chrome-button--icon-only': state.settings.customizeIconOnly }" type="button" aria-label="Customize" title="Customize" aria-controls="settings-panel" :aria-expanded="panel === 'settings'" data-panel-trigger @click="togglePanel('settings', $event)"><AppIcon name="settings" :size="24" /><span v-if="!state.settings.customizeIconOnly">Customize</span></button>
    </header>

    <ClockWidget :time="time" :period="period" :date-label="dateLabel" :greeting="greeting" :settings="state.settings">
      <div v-if="clockWidgetPlugins.length" class="clock-widgets">
        <section v-for="plugin in clockWidgetPlugins" :key="plugin.id" class="clock-plugin-widget" :class="[`clock-plugin-widget--${preferences[plugin.id]?.widgetSize}`, { 'plugin-widget--dialog': plugin.views.panel?.presentation === 'dialog', 'plugin-widget--active': focusedDialogWidget?.id === plugin.id }]" :data-dialog-widget="plugin.views.panel?.presentation === 'dialog' ? plugin.id : undefined" :aria-label="`${plugin.name} widget`">
          <PluginView :runtime="plugins" :plugin-id="plugin.id" kind="widget" :focus-request="widgetFocusRequest?.pluginId === plugin.id ? widgetFocusRequest.request : undefined" @focus-result="completeWidgetFocus" />
        </section>
      </div>
    </ClockWidget>

    <div v-if="sideWidgetPlugins.length" class="plugin-widgets">
      <div v-for="side in widgetSides" :key="side" class="widget-column" :class="`widget-column--${side}`">
        <section v-for="plugin in sideWidgetPlugins.filter(item => preferences[item.id]?.widgetSide === side)" :key="plugin.id" class="plugin-widget" :class="[`plugin-widget--${preferences[plugin.id]?.widgetSize}`, { 'plugin-widget--dialog': plugin.views.panel?.presentation === 'dialog', 'plugin-widget--active': focusedDialogWidget?.id === plugin.id }]" :data-dialog-widget="plugin.views.panel?.presentation === 'dialog' ? plugin.id : undefined" :aria-label="`${plugin.name} widget`">
          <header v-if="plugin.views.panel?.presentation !== 'dialog'"><h2>{{ plugin.name }}</h2><button v-if="plugin.views.panel" class="text-button" type="button" :aria-label="`Open ${plugin.name}`" data-panel-trigger @click="togglePanel(`plugin:${plugin.id}`, $event)">Open</button></header>
          <PluginView :runtime="plugins" :plugin-id="plugin.id" kind="widget" :focus-request="widgetFocusRequest?.pluginId === plugin.id ? widgetFocusRequest.request : undefined" @focus-result="completeWidgetFocus" />
        </section>
      </div>
    </div>
    <Transition name="panel"><PhotoDetails v-if="panel === 'photo'" id="photo-panel" :photo="photo" @close="closePanel" @next="nextPhoto" @daily="todaysPhoto" /></Transition>
    <Transition name="panel"><TodoPanel v-if="panel === 'todos' && state.settings.showTodos" id="todo-panel" @close="closePanel" /></Transition>
    <Transition name="panel"><SettingsPanel v-if="panel === 'settings'" id="settings-panel" :settings="state.settings" @close="closePanel" @update="updateSettings">
      <p v-if="pluginError" class="fp-error" role="status">{{ pluginError }}</p>
      <HotbarSettings :plugins="installedPlugins" :preferences="preferences" :issues="issues" @update="plugins.updatePreferences" @reorder="reorderHotbarPlugins" />
      <PluginManager :plugins="installedPlugins" :sources="sources" :preferences="preferences" :issues="issues" :broker="broker" @update="plugins.updatePreferences" @configure="togglePanel(`configure:${$event}`)" />
      <ConnectionManager :sources="sources" :broker="broker" />
      <ConfigManager :workspace="state" :installed-package-ids="plugins.packages.value.map(pkg => pkg.id)" :apply-manifest="importConfiguration" />
    </SettingsPanel></Transition>
    <Transition name="search-backdrop"><div v-if="dialogPanel || focusedDialogWidget" class="plugin-dialog-backdrop" aria-hidden="true" @pointerdown.prevent="dismissDialog" /></Transition>
    <Transition name="panel">
      <PanelShell v-if="panelPlugin" :id="`plugin-${panelPlugin.id}`" :key="panel ?? undefined" class="plugin-panel" :class="[`plugin-panel--${preferences[panelPlugin.id]?.panelSide}`, `plugin-panel--${preferences[panelPlugin.id]?.panelSize}`, { 'plugin-panel--drawer': panelPlugin.views.panel?.presentation === 'drawer' && !panel?.startsWith('configure:'), 'plugin-panel--dialog': dialogPanel }]" :title="panel?.startsWith('configure:') ? `Configure ${panelPlugin.name}` : panelPlugin.name" :actions="panelActions" :chromeless="!!dialogPanel" @close="closePanel">
        <PluginView :runtime="plugins" :plugin-id="panelPlugin.id" :kind="panel?.startsWith('configure:') ? 'settings' : 'panel'" :focus-request="panel?.startsWith('plugin:') ? panelFocusRequests[panelPlugin.id] : undefined" :on-panel-actions="publishPanelActions" @focus-result="consumePanelFocus(panelPlugin.id, $event)" />
      </PanelShell>
    </Transition>

    <p v-if="storageError" class="storage-notice" role="status"><AppIcon name="info" :size="16" />{{ storageError }}</p>
    <footer class="page-footer" :class="{ 'page-footer--with-plugins': hotbarPlugins.length }">
      <button class="location-button chrome-button" :class="{ 'chrome-button--icon-only': state.settings.locationIconOnly, 'chrome-button--right': state.settings.todoPosition === 'left' }" type="button" :aria-label="locationButtonLabel" :title="locationButtonLabel" aria-controls="photo-panel" :aria-expanded="panel === 'photo'" data-panel-trigger @click="togglePanel('photo', $event)"><AppIcon name="pin" :size="24" /><span v-if="!state.settings.locationIconOnly"><span class="location-name">{{ photo.location }}, {{ photo.country }}</span><span class="location-hint">About this place <AppIcon name="info" :size="12" /></span></span></button>
      <nav v-if="hotbarPlugins.length" class="plugin-launcher" aria-label="Plugin panels">
        <div class="plugin-launcher-items">
          <button v-for="plugin in hotbarPlugins" :key="plugin.id" class="plugin-launcher-button" :class="{ 'plugin-launcher-button--dragging': draggedPluginId === plugin.id, 'plugin-launcher-button--drop-target': draggedPluginId && draggedPluginId !== plugin.id && dragTargetId === plugin.id }" type="button" :aria-label="plugin.name" :title="pluginHotkeys[plugin.id] ? `${plugin.name} (${pluginHotkeys[plugin.id]})` : plugin.name" :aria-keyshortcuts="ariaShortcut(pluginHotkeys[plugin.id])" :aria-controls="`plugin-${plugin.id}`" :aria-expanded="panel === `plugin:${plugin.id}`" draggable="true" data-panel-trigger @click="togglePanel(`plugin:${plugin.id}`, $event)" @dragstart="startHotbarDrag($event, plugin.id)" @dragover.prevent="dragTargetId = plugin.id" @drop.prevent.stop="dropHotbarPlugin(plugin.id)" @dragend="endHotbarDrag">
            <AppIcon v-if="plugin.icon" :name="plugin.icon" :size="21" />
            <span v-if="!plugin.icon" class="plugin-launcher-label">{{ plugin.name }}</span>
          </button>
        </div>
      </nav>
      <p v-if="state.settings.showQuote" class="daily-thought">{{ thought }}</p>
      <button v-if="state.settings.showTodos" class="todo-trigger chrome-button" :class="{ 'chrome-button--icon-only': state.settings.todoIconOnly, 'chrome-button--right': state.settings.todoPosition === 'right' }" type="button" :aria-label="todoButtonLabel" :title="todoButtonLabel" aria-controls="todo-panel" :aria-expanded="panel === 'todos'" data-panel-trigger @click="togglePanel('todos', $event)"><AppIcon name="list" :size="24" /><span v-if="!state.settings.todoIconOnly">To-do</span><span v-if="remainingTasks && !state.settings.todoIconOnly" class="todo-count" aria-hidden="true">{{ remainingTasks > 99 ? '99+' : remainingTasks }}</span></button>
    </footer>
  </main>
</template>
