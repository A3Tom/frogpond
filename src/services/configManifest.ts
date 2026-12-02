import { parseWorkspace, WORKSPACE_STORAGE_KEY } from '../composables/useWorkspace'
import { canonicalJson, notifyRecordsChanged, PREFIX } from '../plugins/records'
import { parseHotkey } from '../plugins/hotkeys'
import { validHotbarPreferences } from '../plugins/hotbar'
import type { Connection, Json } from '../plugins/sdk'
import type { Workspace } from '../types'

export interface ConfigManifest {
  format: 'frogpond-config'
  version: 1
  exportedAt: string
  workspace: Workspace
  /** Original host envelopes retain plugin payloads and future record formats. */
  addons: Record<string, Json>
}
export interface ConfigManifestSummary {
  pluginCount: number
  connectionCount: number
  listCount: number
  taskCount: number
  missingPackageIds: string[]
}

type Envelope = { version: number; value: Json; [key: string]: Json }
const addonKey = /^(preferences|plugin|connection)\.([a-z0-9][a-z0-9._-]*)$/
const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key)
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function strings(value: unknown): value is Record<string, string> {
  return record(value) && Object.values(value).every(item => typeof item === 'string')
}
function json(value: unknown): value is Json {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  return Array.isArray(value) ? value.every(json) : record(value) && Object.values(value).every(json)
}
function validEnvelope(value: unknown): value is Envelope {
  return record(value) && Number.isSafeInteger(value.version) && (value.version as number) >= 1
    && own(value, 'value') && json(value)
}
function compatiblePreferences(value: unknown): boolean {
  if (!record(value) || value.version !== 1 || typeof value.enabled !== 'boolean' || typeof value.widget !== 'boolean'
    || !Array.isArray(value.connectionIds) || value.connectionIds.some(id => typeof id !== 'string')) return false
  return (value.hidden === undefined || typeof value.hidden === 'boolean')
    && validHotbarPreferences(value)
    && (value.hotkey === undefined || typeof value.hotkey === 'string' && (value.hotkey === '' || parseHotkey(value.hotkey) !== null))
    && (value.connectionMode === undefined || value.connectionMode === 'all' || value.connectionMode === 'selected')
    && (value.panelSide === undefined || value.panelSide === 'left' || value.panelSide === 'right')
    && (value.widgetSide === undefined || value.widgetSide === 'left' || value.widgetSide === 'right' || value.widgetSide === 'clock')
    && (value.panelSize === undefined || value.panelSize === 'regular' || value.panelSize === 'wide')
    && (value.widgetSize === undefined || value.widgetSize === 'compact' || value.widgetSize === 'regular')
}
function compatibleConnection(value: unknown, id: string): value is Connection {
  return record(value) && value.version === 1 && value.id === id
    && typeof value.sourceId === 'string' && /^[a-z0-9][a-z0-9._-]*$/.test(value.sourceId)
    && typeof value.name === 'string' && value.name.trim().length > 0 && value.name.length <= 80
    && typeof value.connected === 'boolean' && Number.isSafeInteger(value.revision)
    && (value.revision as number) > 0 && strings(value.config)
}
function supported(key: string, value: unknown): boolean {
  if (!validEnvelope(value) || value.version !== 1) return false
  if (key.startsWith('plugin.')) return true
  if (key.startsWith('preferences.')) return compatiblePreferences(value.value)
  return compatibleConnection(value.value, key.slice('connection.'.length))
}
function validateAddon(key: string, value: unknown): asserts value is Envelope {
  if (!addonKey.test(key) || !validEnvelope(value)) throw new Error(`Configuration record ${key} is invalid.`)
  if (value.version !== 1 || key.startsWith('plugin.')) return
  // Unknown host payload versions remain opaque, just like unknown envelopes.
  if (record(value.value) && Number.isSafeInteger(value.value.version) && (value.value.version as number) > 1) return
  if (!supported(key, value)) throw new Error(`Configuration record ${key} is invalid.`)
}
function validateWorkspace(value: unknown): asserts value is Workspace {
  if (!record(value) || value.version !== 1 || !parseWorkspace(JSON.stringify(value))
    || !record(value.settings) || !Array.isArray(value.lists)
    || !value.lists.some(list => record(list) && list.id === value.activeListId)
    || !Number.isSafeInteger(value.photoOffset) || (value.photoOffset as number) < 0
    || typeof value.photoDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.photoDate)) {
    throw new Error('The configuration contains an invalid or unsupported workspace.')
  }
  const settings = value.settings
  if (typeof settings.name !== 'string' || settings.name.length > 80
    || (settings.clockFormat !== '12' && settings.clockFormat !== '24')
    || (settings.todoPosition !== 'left' && settings.todoPosition !== 'right')
    || (settings.clockPosition !== 'center' && settings.clockPosition !== 'upper')
    || ['showSeconds', 'showGreeting', 'showQuote', 'showTodos'].some(key => typeof settings[key] !== 'boolean')
    || ['customizeIconOnly', 'locationIconOnly', 'todoIconOnly', 'frogpondIconOnly'].some(key => own(settings, key) && typeof settings[key] !== 'boolean')
    || typeof settings.overlay !== 'number' || !Number.isFinite(settings.overlay) || settings.overlay < 0 || settings.overlay > 0.85) {
    throw new Error('The configuration contains invalid workspace settings.')
  }
}
function readJson(raw: string, label: string): unknown {
  try { return JSON.parse(raw) } catch { throw new Error(`${label} is unreadable; it has been retained.`) }
}
function storageKeys(): string[] {
  return Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
    .filter((key): key is string => key !== null)
}

/** Export live workspace state, even before its first browser-storage write. */
export function createConfigManifest(workspace: Workspace): string {
  const savedWorkspace = localStorage.getItem(WORKSPACE_STORAGE_KEY)
  if (savedWorkspace !== null) validateWorkspace(readJson(savedWorkspace, 'Saved workspace'))
  const addons: Record<string, Json> = {}
  for (const storageKey of storageKeys().sort()) {
    if (!storageKey.startsWith(PREFIX)) continue
    const key = storageKey.slice(PREFIX.length)
    if (!addonKey.test(key)) continue
    const value = readJson(localStorage.getItem(storageKey)!, `Saved ${key}`)
    validateAddon(key, value)
    addons[key] = value
  }
  const manifest = { format: 'frogpond-config', version: 1, exportedAt: new Date().toISOString(), workspace, addons }
  // Round-tripping also detaches Vue proxies and validates a supplied live snapshot.
  return JSON.stringify(parseConfigManifest(JSON.stringify(manifest)), null, 2)
}

export function parseConfigManifest(text: string): ConfigManifest {
  let value: unknown
  try { value = JSON.parse(text) } catch { throw new Error('Choose a valid Frogpond configuration JSON file.') }
  if (!record(value) || value.format !== 'frogpond-config' || value.version !== 1) {
    throw new Error('This is not a supported Frogpond configuration manifest (version 1).')
  }
  if (typeof value.exportedAt !== 'string' || !Number.isFinite(Date.parse(value.exportedAt)) || !record(value.addons)) {
    throw new Error('The configuration manifest is incomplete.')
  }
  validateWorkspace(value.workspace)
  for (const [key, entry] of Object.entries(value.addons)) validateAddon(key, entry)
  return value as unknown as ConfigManifest
}

export function summarizeConfigManifest(manifest: ConfigManifest, installedPackageIds: readonly string[] = []): ConfigManifestSummary {
  const plugins = new Set<string>()
  const sources = new Set<string>()
  let connectionCount = 0
  for (const [key, envelope] of Object.entries(manifest.addons)) {
    const [, kind, id] = addonKey.exec(key)!
    if (kind === 'preferences' || kind === 'plugin') plugins.add(id!)
    else {
      connectionCount++
      if (validEnvelope(envelope) && record(envelope.value) && typeof envelope.value.sourceId === 'string') sources.add(envelope.value.sourceId)
    }
  }
  return {
    pluginCount: plugins.size, connectionCount, listCount: manifest.workspace.lists.length,
    taskCount: manifest.workspace.lists.reduce((count, list) => count + list.tasks.length, 0),
    missingPackageIds: [...new Set([...plugins, ...sources])].filter(id => !installedPackageIds.includes(id)).sort(),
  }
}

/** Apply only after preview/confirmation. Callers reload after success. */
export async function applyConfigManifest(input: ConfigManifest, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  // Do not trust callers to have kept the parsed preview unchanged.
  const manifest = parseConfigManifest(JSON.stringify(input))
  const ids = new Set(Object.keys(manifest.addons).filter(key => key.startsWith('connection.')).map(key => key.slice('connection.'.length)))
  for (const key of storageKeys()) if (key.startsWith(PREFIX + 'connection.')) ids.add(key.slice((PREFIX + 'connection.').length))
  if (ids.size && !navigator.locks?.request) throw new Error('Importing connections needs browser Web Locks. Use a supported browser in a secure context.')
  const lock = async (pending: string[], task: () => void): Promise<void> => {
    signal?.throwIfAborted()
    const id = pending.shift()
    if (id === undefined) { task(); return }
    await navigator.locks.request(`frogpond.addons.connection.${id}`, { mode: 'exclusive', ...(signal ? { signal } : {}) }, () => lock(pending, task))
  }
  await lock([...ids].sort(), () => applyValidated(manifest))
}

function applyValidated(manifest: ConfigManifest) {
  const originals = new Map<string, string | null>()
  const changes = new Map<string, string | null>()
  const replacedIds = new Set<string>()
  const savedWorkspace = localStorage.getItem(WORKSPACE_STORAGE_KEY)
  if (savedWorkspace !== null) validateWorkspace(readJson(savedWorkspace, 'Saved workspace'))
  changes.set(WORKSPACE_STORAGE_KEY, JSON.stringify(manifest.workspace))
  const current = new Map<string, unknown>()
  for (const storageKey of storageKeys()) {
    if (!storageKey.startsWith(PREFIX)) continue
    const key = storageKey.slice(PREFIX.length)
    if (!addonKey.test(key)) continue
    const raw = localStorage.getItem(storageKey)!
    let parsed: unknown
    try { parsed = JSON.parse(raw) } catch { parsed = undefined }
    current.set(key, parsed)
    if (supported(key, parsed)) {
      changes.set(storageKey, null)
      if (key.startsWith('connection.')) replacedIds.add(key.slice('connection.'.length))
    } else if (own(manifest.addons, key) && (!json(parsed) || canonicalJson(manifest.addons[key]!) !== canonicalJson(parsed))) {
      throw new Error(`Saved ${key} uses an unreadable or unsupported format. It has been retained; import was cancelled.`)
    }
  }
  for (const [key, imported] of Object.entries(manifest.addons)) {
    // A matching opaque local format stays byte-for-byte intact, including its credentials.
    if (current.has(key) && !supported(key, current.get(key))) continue
    let envelope = imported
    if (key.startsWith('connection.') && validEnvelope(imported) && imported.version === 1) {
      const restored: unknown = imported.value
      if (compatibleConnection(restored, key.slice('connection.'.length))) {
        const previous = current.get(key)
        const oldRevision = validEnvelope(previous) && compatibleConnection(previous.value, key.slice('connection.'.length)) ? previous.value.revision : 0
        const revision = Math.max(restored.revision, oldRevision) + 1
        if (!Number.isSafeInteger(revision)) throw new Error('A connection revision is unsupported; import was cancelled.')
        envelope = { ...imported, value: { ...restored, connected: false, revision } }
        replacedIds.add(key.slice('connection.'.length))
      }
    }
    changes.set(PREFIX + key, JSON.stringify(envelope))
  }
  // Credentials and caches cannot survive replaced/deleted connection identities.
  for (const key of storageKeys()) {
    if ([...replacedIds].some(id => key === PREFIX + `credentials.${id}` || key.startsWith(PREFIX + `cache.${id}.`))) changes.set(key, null)
  }
  for (const key of changes.keys()) originals.set(key, localStorage.getItem(key))
  try {
    // Remove first to release quota for the replacement. No asynchronous work occurs in this batch.
    for (const key of changes.keys()) localStorage.removeItem(key)
    for (const [key, value] of changes) if (value !== null) localStorage.setItem(key, value)
  } catch {
    let restored = true
    try {
      for (const key of changes.keys()) localStorage.removeItem(key)
      for (const [key, value] of originals) if (value !== null) localStorage.setItem(key, value)
    } catch { restored = false }
    if (!restored) notifyRecordsChanged()
    throw new Error(restored ? 'The configuration could not be saved. Your previous configuration was restored.'
      : 'Browser storage failed while restoring the previous configuration. Keep this tab open and export your data before reloading.')
  }
  notifyRecordsChanged()
  // Native storage events reach other tabs; this event updates the importing workspace too.
  window.dispatchEvent(new StorageEvent('storage', { key: WORKSPACE_STORAGE_KEY, newValue: JSON.stringify(manifest.workspace) }))
}
