import type { Json, SourceInstance } from '../../../src/plugins/sdk'
import { AZURE_INVENTORY_CAPABILITY, parseInventory } from '../shared/inventory'

export const NATIVE_HOST = 'com.frogpond.azure_resources'
const GUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

interface NativeEvent<T> { addListener(listener: T): void; removeListener(listener: T): void }
interface NativePort {
  onMessage: NativeEvent<(message: unknown) => void>
  onDisconnect: NativeEvent<() => void>
  postMessage(message: unknown): void
  disconnect(): void
}
interface NativeRuntime { connectNative(name: string): NativePort; lastError?: { message?: string } }
type NativeAction = 'check' | 'inventory'

const helperMessages = new Map([
  ['cli-missing', 'Azure CLI is unavailable to the Azure resources helper. Install Azure CLI and restart the browser.'],
  ['cli', 'Azure CLI could not list subscriptions. Run az login, then reconnect in Customize.'],
  ['login', 'Azure CLI has no signed-in subscription. Run az login, then reconnect in Customize.'],
  ['cloud', 'The Azure resources helper supports public Azure. Sign in to AzureCloud using Azure CLI and reconnect.'],
  ['tenant', 'Azure CLI has no visible subscriptions in this tenant. Sign in to that tenant or clear the Azure tenant ID in Customize.'],
  ['token', 'Azure CLI could not authorize the connection. Run az login for your Azure tenant, then reconnect.'],
  ['timeout', 'Azure CLI or Azure Resource Graph took too long to respond. Try again.'],
])

function nativeFailure(message = '') {
  if (/native messaging host.*not found/i.test(message)) return new Error('Register the Azure resources helper for this browser and reconnect in Customize.')
  if (/forbidden|not allowed/i.test(message)) return new Error('Register the Azure resources helper again using this browser’s Frogpond extension ID.')
  if (/failed to start/i.test(message)) return new Error('The browser could not start the Azure resources helper. Check its registration and Node installation.')
  return new Error('The Azure resources helper did not finish. Check its registration and try again.')
}

function invalidResponse() { return new Error('The Azure resources helper returned an unreadable response. Update its files and reconnect.') }

function runNative(action: NativeAction, signal: AbortSignal, tenantId?: string): Promise<Json> {
  const native = (globalThis as { chrome?: { runtime?: NativeRuntime } }).chrome?.runtime
  if (!native?.connectNative) throw new Error('Azure resource reads need the unpacked Frogpond extension and its registered Azure resources helper.')
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    let port: NativePort
    try { port = native.connectNative(NATIVE_HOST) }
    catch { reject(nativeFailure()); return }

    const data = { version: 1, subscriptions: [] as unknown[], resources: [] as unknown[], issues: [] as unknown[] }
    let finished = false
    const timer = setTimeout(() => finish(new Error('The Azure resources helper took too long. Try refreshing.')), 9_250)

    function finish(error?: unknown, value?: Json) {
      if (finished) return
      finished = true
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      port.onMessage.removeListener(message)
      port.onDisconnect.removeListener(disconnect)
      try { port.disconnect() } catch { /* The native host may already have exited. */ }
      if (error !== undefined) reject(error)
      else resolve(value ?? null)
    }

    function abort() { finish(signal.reason ?? new DOMException('Azure resource read cancelled.', 'AbortError')) }
    function disconnect() { finish(nativeFailure(native?.lastError?.message)) }
    function message(value: unknown) {
      if (finished || signal.aborted) return
      if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1 || !('kind' in value)) { finish(invalidResponse()); return }
      const kind = value.kind
      if (kind === 'error') {
        const code = 'code' in value && typeof value.code === 'string' ? value.code : ''
        finish(new Error(helperMessages.get(code) ?? 'The Azure resources helper could not complete the request.'))
      } else if (kind === 'done') {
        if (action === 'check') { finish(); return }
        try {
          // Only the shared parser's validated and normalized data crosses the SDK boundary.
          finish(undefined, parseInventory(data))
        } catch { finish(invalidResponse()) }
      } else if (action === 'inventory' && (kind === 'subscriptions' || kind === 'resources' || kind === 'issues') && 'entries' in value && Array.isArray(value.entries) && value.entries.length <= 50) {
        data[kind].push(...value.entries)
      } else finish(invalidResponse())
    }

    port.onMessage.addListener(message)
    port.onDisconnect.addListener(disconnect)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) { abort(); return }
    try { port.postMessage({ version: 1, action, ...(tenantId ? { tenantId } : {}) }) }
    catch { finish(nativeFailure()) }
  })
}

function tenantFor(config: Record<string, string>) {
  const tenantId = config.tenantId?.trim().toLowerCase()
  if (tenantId && !GUID.test(tenantId)) throw new Error('Enter the Azure tenant ID as a GUID, or leave it blank to see all tenants.')
  return tenantId
}

export function createSource(): SourceInstance {
  return {
    async connect(request) { await runNative('check', request.signal, tenantFor(request.config)) },
    async query(request) {
      if (request.capability !== AZURE_INVENTORY_CAPABILITY || request.params === null || typeof request.params !== 'object' || Array.isArray(request.params) || Object.keys(request.params).length) throw new Error('Unsupported Azure resource inventory query.')
      return runNative('inventory', request.signal, tenantFor(request.config))
    },
  }
}
