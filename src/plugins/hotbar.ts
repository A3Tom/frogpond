import { hotkeysConflict, parseHotkey } from './hotkeys'
import type { InstalledPlugin, PluginPreferences } from './sdk'

type Preferences = Record<string, PluginPreferences>

/** Optional additions to the version-1 host preferences; omitted fields keep old behaviour. */
export function validHotbarPreferences(value: { showInHotbar?: unknown; hotbarPosition?: unknown }): boolean {
  return (value.showInHotbar === undefined || typeof value.showInHotbar === 'boolean')
    && (value.hotbarPosition === undefined || typeof value.hotbarPosition === 'number'
      && Number.isSafeInteger(value.hotbarPosition) && value.hotbarPosition >= 0)
}

function availablePanel(plugin: InstalledPlugin, preferences: Preferences): boolean {
  const saved = preferences[plugin.id]
  return !!saved?.enabled && !saved.hidden && !!plugin.views.panel
}

/** Stable catalog ordering remains the default until the user moves an item. */
export function getHotbarPlugins(plugins: readonly InstalledPlugin[], preferences: Preferences): InstalledPlugin[] {
  return plugins.filter(plugin => availablePanel(plugin, preferences) && preferences[plugin.id]?.showInHotbar !== false)
    .sort((left, right) => (preferences[left.id]?.hotbarPosition ?? Infinity) - (preferences[right.id]?.hotbarPosition ?? Infinity))
}

/** Saved shortcuts take priority over automatic digits and remain usable off the hotbar. */
export function getPluginHotkeys(plugins: readonly InstalledPlugin[], preferences: Preferences): Record<string, string> {
  const shortcuts: Record<string, string> = {}
  const reserved: string[] = []
  for (const plugin of plugins) {
    if (!availablePanel(plugin, preferences)) continue
    const value = preferences[plugin.id]?.hotkey
    const parsed = value ? parseHotkey(value) : null
    if (!parsed || reserved.some(shortcut => hotkeysConflict(shortcut, parsed.value))) continue
    shortcuts[plugin.id] = parsed.value
    reserved.push(parsed.value)
  }
  getHotbarPlugins(plugins, preferences).slice(0, 10).forEach((plugin, index) => {
    if (preferences[plugin.id]?.hotkey !== undefined) return
    const shortcut = '1234567890'[index]!
    if (!reserved.some(value => hotkeysConflict(value, shortcut))) shortcuts[plugin.id] = shortcut
  })
  return shortcuts
}

/** Move to the target's position, supporting adjacent buttons and drag-and-drop alike. */
export function reorderHotbar(orderedIds: readonly string[], fromId: string, toId: string): string[] {
  const from = orderedIds.indexOf(fromId), to = orderedIds.indexOf(toId)
  const next = [...orderedIds]
  if (from < 0 || to < 0 || from === to) return next
  next.splice(from, 1)
  next.splice(to, 0, fromId)
  return next
}
