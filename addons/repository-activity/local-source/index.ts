import type { Json, SourceInstance, SourceRequest } from '../../../src/plugins/sdk'
import { isRecord, parseRepositoryActivity, validateActivityQuery } from '../shared/activity'

export const NATIVE_HOST = 'com.frogpond.repositories'

interface NativeEvent<T> { addListener(listener: T): void; removeListener(listener: T): void }
interface NativePort {
  onMessage: NativeEvent<(message: unknown) => void>
  onDisconnect: NativeEvent<() => void>
  postMessage(message: unknown): void
  disconnect(): void
}
interface NativeRuntime {
  connectNative(name: string): NativePort
  lastError?: { message?: string }
}

function runtime(): NativeRuntime {
  const chrome = (globalThis as { chrome?: { runtime?: NativeRuntime } }).chrome
  if (!chrome?.runtime?.connectNative) throw new Error('Local repositories need the unpacked Frogpond extension and its registered local helper. Browser previews cannot scan your computer.')
  return chrome.runtime
}

function rootFor(request: SourceRequest): string {
  const root = request.config.root?.trim()
  if (!root || !(/^(?:\/|[a-z]:[\\/]|\\\\)/i.test(root)) || root.includes('\0')) throw new Error('Enter the absolute path to your repositories directory in Customize.')
  return root
}

function nativeFailure(message = ''): Error {
  // Classify browser errors without forwarding arbitrary process details.
  if (/native messaging host.*not found/i.test(message)) return new Error('The local helper is not registered where this browser looks for it. Register it for this browser; Flatpak Chrome needs the --flatpak option.')
  if (/forbidden|not allowed/i.test(message)) return new Error('This Frogpond extension ID is not allowed by the local helper registration. Register again using this browser’s current extension ID.')
  if (/failed to start/i.test(message)) return new Error('This browser found the local helper but could not start it. Check the registered Node path and executable access; Flatpak Chrome needs the --flatpak bridge.')
  if (/host has exited/i.test(message)) return new Error('The local helper exited before replying. Check Node/Git access; for Flatpak Chrome, check the repository bridge registration and D-Bus permission.')
  if (/communicating with/i.test(message)) return new Error('The browser could not read the local helper response. Update the helper and reconnect.')
  return new Error('The local helper is unavailable. Check its registration for this browser and Frogpond extension ID; Flatpak Chrome needs the --flatpak bridge.')
}

function scan(request: SourceRequest): Promise<Json> {
  const root = rootFor(request)
  const native = runtime()
  request.signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    let port: NativePort
    try { port = native.connectNative(NATIVE_HOST) }
    catch { reject(nativeFailure()); return }
    let finished = false
    const timer = setTimeout(() => finish(new Error('The repository scan took too long. Choose a smaller repositories directory and refresh.')), 9_000)
    function finish(error?: unknown, value?: Json) {
      if (finished) return
      finished = true
      clearTimeout(timer)
      request.signal.removeEventListener('abort', abort)
      port.onMessage.removeListener(message)
      port.onDisconnect.removeListener(disconnect)
      try { port.disconnect() } catch { /* The helper may already have exited. */ }
      if (error) reject(error)
      else resolve(value!)
    }
    function abort() { finish(request.signal.reason ?? new DOMException('Scan cancelled.', 'AbortError')) }
    function message(value: unknown) {
      if (finished || request.signal.aborted) return
      try {
        // The helper owns these fixed errors; do not expose arbitrary process/OS messages.
        if (isRecord(value) && value.version === 1 && typeof value.error === 'string') {
          const allowed = new Set(['Choose an existing repositories directory.', 'Git is not installed or is unavailable.', 'The repositories directory could not be read.', 'The repository scan could not be completed.'])
          throw new Error(allowed.has(value.error) ? value.error : 'The local helper could not scan this directory. Check its path and access, then refresh.')
        }
        const result = parseRepositoryActivity(value)
        if (result.kind !== 'local') throw new Error('The local helper returned an unsupported activity type.')
        finish(undefined, result)
      } catch (error) { finish(error) }
    }
    function disconnect() {
      // Reading lastError inside the callback also consumes Chrome’s error.
      finish(nativeFailure(native.lastError?.message))
    }
    port.onMessage.addListener(message)
    port.onDisconnect.addListener(disconnect)
    request.signal.addEventListener('abort', abort, { once: true })
    if (request.signal.aborted) { abort(); return }
    try { port.postMessage({ version: 1, action: 'scan', root }) }
    catch { finish(new Error('The local helper could not receive the scan request. Reconnect and try again.')) }
  })
}

export function createSource(): SourceInstance {
  return {
    async connect(request) { await scan(request) },
    async query(request) {
      validateActivityQuery(request.capability, request.params)
      return scan(request)
    },
  }
}
