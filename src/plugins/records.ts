import type { Dispose, Json } from './sdk'

export const PREFIX = 'frogpond.addons.v1.'
const listeners = new Set<(key: string | null) => void>()
export function subscribeRecords(listener: (key: string | null) => void): Dispose {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function notify(key: string | null) { for (const listener of listeners) listener(key) }
/** Re-read records after a complete configuration import, including in this tab. */
export function notifyRecordsChanged() { notify(null) }
if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === null || event.key.startsWith(PREFIX)) notify(event.key)
  })
}
export function readRecord<T>(key: string): T | null {
  const raw = localStorage.getItem(PREFIX + key)
  if (raw === null) return null
  let envelope: { version?: number; value?: T }
  try { envelope = JSON.parse(raw) } catch { throw new Error(`Saved ${key} is unreadable; it has been retained.`) }
  if (envelope?.version !== 1 || !('value' in envelope)) throw new Error(`Saved ${key} uses an unsupported schema; it has been retained.`)
  return envelope.value as T
}
export function writeRecord(key: string, value: unknown) {
  localStorage.setItem(PREFIX + key, JSON.stringify({ version: 1, value }))
  notify(PREFIX + key)
}
export function removeRecord(key: string) { localStorage.removeItem(PREFIX + key); notify(PREFIX + key) }
export function recordKeys(start: string): string[] {
  return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    .filter((key): key is string => key !== null && key.startsWith(PREFIX + start))
    .map(key => key.slice(PREFIX.length))
}
export function canonicalJson(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key]!)}`).join(',')}}`
  return JSON.stringify(value)
}
export function storageAvailable(): boolean {
  try { const key = PREFIX + 'probe'; localStorage.setItem(key, '1'); localStorage.removeItem(key); return true } catch { return false }
}
