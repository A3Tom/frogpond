import { computed, reactive, ref } from 'vue'
import { importPackage, loadCatalog, loadSource, packageUrl } from './catalog'
import { ConnectionBroker } from './connections'
import { selectedConnections } from './connectionSelection'
import { hotkeysConflict, parseHotkey } from './hotkeys'
import { validHotbarPreferences } from './hotbar'
import { PREFIX, readRecord, storageAvailable, subscribeRecords, writeRecord } from './records'
import { parseSearchResponse, untilAborted } from './search'
import type { Dispose, InstalledPackage, InstalledPlugin, InstalledSource, Json, PanelAction, PluginContext, PluginInstance, PluginModule, PluginPreferences, PluginSearch, SearchProviderResult, ViewKind } from './sdk'

export function createPluginRuntime() {
  const packages = ref<InstalledPackage[]>([])
  const preferences = reactive<Record<string, PluginPreferences>>({})
  const issues = reactive<Record<string, string>>({})
  const error = ref('')
  const ready = ref(false)
  const plugins = computed(() => packages.value.filter((pkg): pkg is InstalledPlugin => pkg.kind === 'plugin'))
  const sources = computed(() => packages.value.filter((pkg): pkg is InstalledSource => pkg.kind === 'data-source'))
  const broker = new ConnectionBroker(() => sources.value, loadSource)
  const activations = new Map<string, { controller: AbortController; pending: Promise<PluginInstance>; cleanups: Set<Dispose>; styles: HTMLLinkElement[] }>()
  const searchListeners = new Set<() => void>()
  const controller = new AbortController()
  let onOpenPanel: (id: string) => void = () => {}
  let stopped = false
  let initializing: Promise<void> | undefined

  function defaults(plugin?: InstalledPlugin): PluginPreferences {
    return { version: 1, enabled: false, hidden: false, widget: false,
      panelSide: plugin?.views.panel?.positions[0] ?? 'right', widgetSide: plugin?.views.widget?.positions[0] ?? 'left',
      panelSize: plugin?.views.panel?.sizes[0] ?? 'regular', widgetSize: plugin?.views.widget?.sizes[0] ?? 'compact', connectionIds: [] }
  }
  function readPreferences(id: string): PluginPreferences {
    const saved = readRecord<PluginPreferences>(`preferences.${id}`)
    const plugin = plugins.value.find(pkg => pkg.id === id)
    if (!saved) return defaults(plugin)
    if (saved.version !== 1 || typeof saved.enabled !== 'boolean' || (saved.hidden !== undefined && typeof saved.hidden !== 'boolean') || (saved.connectionMode !== undefined && saved.connectionMode !== 'all' && saved.connectionMode !== 'selected') || typeof saved.widget !== 'boolean' || !Array.isArray(saved.connectionIds) || saved.connectionIds.some(value => typeof value !== 'string') || !validHotbarPreferences(saved) || (saved.hotkey !== undefined && (typeof saved.hotkey !== 'string' || saved.hotkey !== '' && !parseHotkey(saved.hotkey)))) throw new Error('Saved plugin preferences are incompatible; the record has been retained.')
    const pref = { ...defaults(plugin), ...saved }
    if (pref.hotkey) pref.hotkey = parseHotkey(pref.hotkey)!.value
    if (pref.hidden) pref.enabled = false
    // Compatible package updates may narrow their supported sizes or placement.
    if (plugin?.views.panel) {
      if (!plugin.views.panel.positions.includes(pref.panelSide)) pref.panelSide = plugin.views.panel.positions[0]!
      if (!plugin.views.panel.sizes.includes(pref.panelSize)) pref.panelSize = plugin.views.panel.sizes[0]!
    }
    if (plugin?.views.widget) {
      if (!plugin.views.widget.positions.includes(pref.widgetSide)) pref.widgetSide = plugin.views.widget.positions[0]!
      if (!plugin.views.widget.sizes.includes(pref.widgetSize)) pref.widgetSize = plugin.views.widget.sizes[0]!
    }
    return pref
  }
  function restorePreferences(id: string) {
    try {
      const previous = preferences[id]
      const pref = readPreferences(id)
      preferences[id] = pref
      if (previous?.enabled && !pref.enabled) deactivate(id)
    } catch (cause) { deactivate(id); issues[id] = message(cause); preferences[id] = defaults() }
  }
  const unsubscribe = subscribeRecords(key => {
    if (key === null) {
      for (const id of Object.keys(preferences)) { deactivate(id); restorePreferences(id) }
    } else if (key.startsWith(PREFIX + 'preferences.')) restorePreferences(key.slice((PREFIX + 'preferences.').length))
    if (key === null || key.startsWith(PREFIX + 'connection.')
      || plugins.value.some(plugin => plugin.searchable && (key === PREFIX + `plugin.${plugin.id}` || key === PREFIX + `preferences.${plugin.id}`))) notifySearch()
  })
  function updatePreferences(id: string, patch: Partial<PluginPreferences>) {
    try {
      // Read before every edit so different fields saved in another tab are retained.
      const saved = readPreferences(id)
      const next = { ...saved, ...patch, version: 1,
        ...('connectionIds' in patch && !('connectionMode' in patch) ? { connectionMode: 'selected' as const } : {}) }
      if (!validHotbarPreferences(next)) throw new Error('Choose a valid hotbar visibility and position.')
      if (next.hidden) next.enabled = false
      if (next.hotkey !== undefined && typeof next.hotkey !== 'string') throw new Error('Use a supported keyboard shortcut, such as 1 or Mod+K.')
      if (next.hotkey) {
        const parsed = typeof next.hotkey === 'string' ? parseHotkey(next.hotkey) : null
        if (!parsed) throw new Error('Use a supported keyboard shortcut, such as 1 or Mod+K.')
        next.hotkey = parsed.value
        if (next.enabled && plugins.value.some(plugin => plugin.id !== id && preferences[plugin.id]?.enabled
          && !preferences[plugin.id]?.hidden && preferences[plugin.id]?.hotkey && hotkeysConflict(next.hotkey!, preferences[plugin.id]!.hotkey!))) {
          throw new Error('This shortcut is already used by another enabled plugin. Choose another shortcut.')
        }
      }
      writeRecord(`preferences.${id}`, next)
      if ('enabled' in patch || 'hotkey' in patch || 'showInHotbar' in patch || 'hotbarPosition' in patch) delete issues[id]
    } catch (cause) { issues[id] = message(cause) }
  }
  async function initialize() {
    if (initializing) return initializing
    initializing = (async () => {
      try {
        const catalog = await loadCatalog()
        if (stopped) return
        packages.value = catalog.packages
        for (const plugin of plugins.value) restorePreferences(plugin.id)
        notifySearch()
        // Retain removed packages as visible local records, without running them.
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i)
          if (key?.startsWith(PREFIX + 'preferences.')) {
            const id = key.slice((PREFIX + 'preferences.').length)
            if (!preferences[id]) restorePreferences(id)
          }
        }
        if (!storageAvailable() || !navigator.locks?.request) error.value = 'Shared connections require browser-local storage and Web Locks. This browser cannot provide them.'
      } catch (cause) { if (!stopped) error.value = message(cause) }
      finally { ready.value = true }
    })()
    return initializing
  }
  function message(cause: unknown): string { return cause instanceof Error ? cause.message : 'This local package could not be loaded.' }
  function notifySearch() {
    for (const listener of searchListeners) { try { listener() } catch { /* One consumer cannot interrupt the others. */ } }
  }
  function searchablePlugin(id: string) {
    return plugins.value.find(plugin => plugin.id === id && plugin.searchable && preferences[id]?.enabled && !preferences[id]?.hidden)
  }
  const search: PluginSearch = {
    list() {
      if (stopped) return []
      return plugins.value.filter(plugin => searchablePlugin(plugin.id)).map(({ id, name }) => ({ id, name }))
    },
    async query(providerIds, options = {}) {
      const signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal
      signal.throwIfAborted()
      if (!Array.isArray(providerIds) || providerIds.some(id => typeof id !== 'string')) throw new Error('Choose valid search providers.')
      const publish = (result: SearchProviderResult) => {
        if (!signal.aborted && options.onUpdate) {
          // Consumer edits or exceptions must not change the final response or another provider.
          try { options.onUpdate(structuredClone(result)) } catch { /* Keep delivering other providers. */ }
        }
        return result
      }
      return Promise.all([...new Set(providerIds)].map(async (providerId): Promise<SearchProviderResult> => {
        const plugin = searchablePlugin(providerId)
        if (!plugin) return publish({ providerId, items: [], error: 'This search provider is unavailable or disabled.' })
        const active = activate(plugin)
        const requestController = new AbortController()
        const combined = AbortSignal.any([signal, active.controller.signal, requestController.signal])
        let finished = false
        let result: SearchProviderResult
        try {
          const instance = await untilAborted(active.pending, combined)
          combined.throwIfAborted()
          const response = await untilAborted(Promise.resolve(instance.search!({
            signal: combined,
            refresh: options.refresh,
            onUpdate(value) {
              if (finished || combined.aborted || !searchablePlugin(providerId)) return
              try { publish({ providerId, ...parseSearchResponse(value) }) }
              catch (cause) { requestController.abort(cause) }
            },
          })), combined)
          combined.throwIfAborted()
          result = { providerId, ...parseSearchResponse(response) }
        } catch (cause) {
          signal.throwIfAborted()
          result = { providerId, items: [], error: active.controller.signal.aborted
            ? issues[providerId] ?? 'This search provider is unavailable or disabled.' : message(cause) }
        } finally { finished = true }
        return publish(result)
      }))
    },
    subscribe(listener) {
      if (stopped) return () => {}
      searchListeners.add(listener)
      return () => { searchListeners.delete(listener) }
    },
    open(providerId) {
      if (!stopped && searchablePlugin(providerId)?.views.panel) onOpenPanel(providerId)
    },
  }
  function deactivate(id: string) {
    const active = activations.get(id)
    if (!active) return
    activations.delete(id)
    active.controller.abort()
    for (const cleanup of active.cleanups) { try { cleanup() } catch { /* Dispose the remaining views. */ } }
    active.cleanups.clear()
    active.pending.then(instance => { try { instance.dispose?.() } catch { /* Already inactive. */ } }, () => {})
    for (const style of active.styles) style.remove()
  }
  function activate(plugin: InstalledPlugin) {
    const existing = activations.get(plugin.id)
    if (existing) return existing
    const controller = new AbortController()
    const cleanups = new Set<Dispose>()
    const guard = () => { if (controller.signal.aborted) throw new DOMException('Plugin is disabled.', 'AbortError') }
    const subscribe = (listen: (cb: () => void) => Dispose, listener: () => void) => {
      guard()
      const remove = listen(() => {
        if (!controller.signal.aborted) {
          try { listener() } catch (cause) { issues[plugin.id] = message(cause) }
        }
      })
      const dispose = () => { remove(); cleanups.delete(dispose) }
      cleanups.add(dispose)
      return dispose
    }
    const context: PluginContext = {
      id: plugin.id, signal: controller.signal,
      storage: {
        read<T extends Json>(fallback: T): T {
          guard()
          const key = `plugin.${plugin.id}`
          const saved = readRecord<T>(key)
          return saved === null && localStorage.getItem(PREFIX + key) === null ? structuredClone(fallback) : saved as T
        },
        write(value) { guard(); writeRecord(`plugin.${plugin.id}`, value) },
        subscribe(listener) { return subscribe(cb => subscribeRecords(key => { if (key === null || key === PREFIX + `plugin.${plugin.id}`) cb() }), listener) },
      },
      connections: {
        list() {
          guard()
          return selectedConnections(plugin, preferences[plugin.id] ?? defaults(plugin), sources.value, broker.safeList())
        },
        subscribe(listener) { return subscribe(cb => subscribeRecords(key => { if (key === null || key.startsWith(PREFIX + 'connection.') || key === PREFIX + `preferences.${plugin.id}`) cb() }), listener) },
      },
      query(id, capability, params, options) {
        guard()
        const connection = context.connections.list().find(conn => conn.id === id)
        if (!connection || !plugin.requires?.some(req => req.sourceId === connection.sourceId && req.capability === capability)) return Promise.resolve({ connectionId: id, status: 'error', error: 'Select a compatible connection in Customize.' })
        return broker.query(id, capability, params, { ...options, signal: options?.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal })
      },
      search: {
        list() { guard(); return search.list() },
        query(ids, options) {
          guard()
          return search.query(ids, { ...options, signal: options?.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal })
        },
        subscribe(listener) { return subscribe(cb => search.subscribe(cb), listener) },
        open(id) { guard(); search.open(id) },
      },
      openPanel() { guard(); if (plugin.views.panel) onOpenPanel(plugin.id) },
      reportError(cause) { issues[plugin.id] = message(cause) },
    }
    const styles = (plugin.styles ?? []).map(relative => {
      const style = document.createElement('link')
      style.rel = 'stylesheet'; style.href = `${packageUrl(plugin, relative)}?revision=${plugin.revision}`
      document.head.append(style)
      return style
    })
    const pending = (async () => {
      const module = await importPackage(plugin) as PluginModule
      guard()
      if (typeof module.createPlugin !== 'function') throw new Error('Plugin does not export createPlugin().')
      const instance = await module.createPlugin(context)
      for (const kind of ['panel', 'widget', 'settings'] as const) {
        if (!!plugin.views[kind] !== (typeof instance?.[kind] === 'function')) {
          try { instance?.dispose?.() } catch { /* Preserve the useful contract error. */ }
          throw new Error(`Plugin ${kind} view does not match its metadata.`)
        }
      }
      if (!!plugin.searchable !== (typeof instance.search === 'function')) {
        try { instance.dispose?.() } catch { /* Preserve the useful contract error. */ }
        throw new Error('Plugin search provider does not match its metadata.')
      }
      return instance
    })()
    const active = { controller, pending, cleanups, styles }
    activations.set(plugin.id, active)
    pending.catch(cause => { if (!controller.signal.aborted) { issues[plugin.id] = message(cause); deactivate(plugin.id) } })
    return active
  }
  async function mount(id: string, kind: ViewKind, element: HTMLElement, signal: AbortSignal, onError?: (message: string) => void, onPanelActions?: (actions: PanelAction[]) => void, onFocusHandler?: (handler: (() => void) | undefined) => void): Promise<Dispose> {
    const plugin = plugins.value.find(pkg => pkg.id === id)
    if (!plugin || !preferences[id]?.enabled || preferences[id]?.hidden) throw new Error('This plugin is unavailable or disabled.')
    const active = activate(plugin)
    const instance = await active.pending
    const combined = AbortSignal.any([active.controller.signal, signal])
    if (combined.aborted) return () => {}
    let disposed = false
    let cleanup: Dispose | undefined
    let actionsRevision = 0
    const publishActions = kind === 'panel' ? onPanelActions : undefined
    const dispose = () => {
      if (disposed) return
      disposed = true
      combined.removeEventListener('abort', dispose)
      active.cleanups.delete(dispose)
      publishActions?.([])
      onFocusHandler?.(undefined)
      try { cleanup?.() } catch (cause) { issues[id] = message(cause); onError?.(message(cause)) }
      finally { element.replaceChildren() }
    }
    const fail = (cause: unknown) => { issues[id] = message(cause); dispose(); onError?.(message(cause)) }
    const setFocusHandler = (handler: () => void) => {
      if (disposed || combined.aborted) return
      if (typeof handler !== 'function') throw new Error('Invalid view focus handler.')
      onFocusHandler?.(() => {
        if (disposed || combined.aborted) return
        try { handler() } catch (cause) { fail(cause) }
      })
    }
    const setPanelActions = (actions: PanelAction[]) => {
      if (disposed || combined.aborted) return
      const ids = new Set<string>()
      if (!Array.isArray(actions) || actions.some(action => {
        if (!action || typeof action.id !== 'string' || !action.id.trim() || ids.has(action.id)
          || typeof action.label !== 'string' || !action.label.trim() || action.icon !== 'refresh'
          || typeof action.onClick !== 'function' || (action.disabled !== undefined && typeof action.disabled !== 'boolean')) return true
        ids.add(action.id)
        return false
      })) throw new Error('Invalid panel actions.')
      const revision = ++actionsRevision
      publishActions?.(actions.map(({ id, label, icon, disabled, onClick }) => ({
        id, label, icon, disabled,
        async onClick() {
          if (disposed || combined.aborted || disabled || revision !== actionsRevision) return
          try { await onClick() } catch (cause) { if (!disposed && !combined.aborted) fail(cause) }
        },
      })))
    }
    active.cleanups.add(dispose)
    combined.addEventListener('abort', dispose, { once: true })
    try {
      const result = await instance[kind]!(element, { kind, signal: combined, reportError: fail, setFocusHandler,
        ...(publishActions ? { setPanelActions } : {}),
      })
      cleanup = result
      // Disposal may occur while an asynchronous mount is in flight.
      if (disposed) { cleanup(); element.replaceChildren() }
      return dispose
    } catch (cause) { fail(cause); throw cause }
  }
  function dispose() {
    stopped = true; controller.abort(); unsubscribe(); searchListeners.clear(); broker.dispose()
    for (const id of activations.keys()) deactivate(id)
  }
  return { packages, plugins, sources, preferences, issues, error, ready, broker, search, initialize, updatePreferences, mount, dispose,
    setPanelHandler(handler: (id: string) => void) { onOpenPanel = handler } }
}
export type PluginRuntime = ReturnType<typeof createPluginRuntime>
