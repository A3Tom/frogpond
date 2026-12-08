import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSource, NATIVE_HOST } from './index'

function nativePort() {
  const messages = new Set<(value: unknown) => void>()
  const disconnects = new Set<() => void>()
  const port = {
    onMessage: { addListener: messages.add.bind(messages), removeListener: messages.delete.bind(messages) },
    onDisconnect: { addListener: disconnects.add.bind(disconnects), removeListener: disconnects.delete.bind(disconnects) },
    postMessage: vi.fn(),
    disconnect: vi.fn(),
  }
  const connectNative = vi.fn(() => port)
  const runtime = { connectNative, lastError: undefined as { message: string } | undefined }
  vi.stubGlobal('chrome', { runtime })
  return {
    port, connectNative, messages, disconnects,
    emit(value: unknown) { for (const listener of messages) listener(value) },
    disconnect(message: string) {
      runtime.lastError = { message }
      for (const listener of disconnects) listener()
      runtime.lastError = undefined
    },
  }
}

function request(signal: AbortSignal = new AbortController().signal) {
  return { connectionId: 'test', capability: 'azure-inventory', params: {}, config: {}, credentials: {}, signal }
}

afterEach(() => vi.unstubAllGlobals())

describe('Azure Resource Manager connection', () => {
  it('receives streamed inventory and only returns validated resource metadata', async () => {
    const { port, connectNative, emit, messages, disconnects } = nativePort()
    const result = createSource().query(request())
    const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
    const tenantId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
    const resource = { id: `/subscriptions/${id}/resourceGroups/Group`, name: 'Group', type: 'Microsoft.Resources/resourceGroups' }
    expect(connectNative).toHaveBeenCalledWith(NATIVE_HOST)
    expect(port.postMessage).toHaveBeenCalledWith({ version: 1, action: 'inventory' })
    emit({ version: 1, kind: 'subscriptions', entries: [{ id, tenantId, name: 'Work' }] })
    emit({ version: 1, kind: 'resources', entries: [{ ...resource, properties: { secret: 'ignored' } }] })
    emit({ version: 1, kind: 'done' })
    await expect(result).resolves.toEqual({ version: 1, subscriptions: [{ id, tenantId, name: 'Work' }], resources: [resource], issues: [] })
    expect(port.disconnect).toHaveBeenCalledOnce()
    expect(messages.size + disconnects.size).toBe(0)
  })

  it('cancels the port and ignores late frames if the broker aborts a read', async () => {
    const { port, emit } = nativePort()
    const controller = new AbortController()
    const result = createSource().query(request(controller.signal))
    controller.abort(new DOMException('Connection changed.', 'AbortError'))
    emit({ version: 1, kind: 'done' })
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    expect(port.disconnect).toHaveBeenCalledOnce()
  })

  it('passes a validated tenant scope to the helper', async () => {
    const { port, connectNative, emit } = nativePort()
    const adapter = createSource()
    await expect(adapter.connect({ ...request(), config: { tenantId: 'wrong' } })).rejects.toThrow('as a GUID')
    expect(connectNative).not.toHaveBeenCalled()
    const result = adapter.connect({ ...request(), config: { tenantId: 'BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB' } })
    expect(port.postMessage).toHaveBeenCalledWith({ version: 1, action: 'check', tenantId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' })
    emit({ version: 1, kind: 'done' })
    await expect(result).resolves.toBeUndefined()
  })

  it.each([
    ['Specified native messaging host not found.', '--flatpak com.google.Chrome'],
    ['Access to the specified native messaging host is forbidden.', 'does not allow this Frogpond extension ID'],
    ['Failed to start native messaging host.', 'could not start it. Re-run the registration command with --check'],
    ['Native host has exited.', 'verify the Azure Resources bridge permission'],
    ['Error when communicating with the native messaging host.', 'could not read the Azure Resources helper response'],
  ])('gives an actionable diagnosis for %s', async (message, guidance) => {
    const { disconnect } = nativePort()
    const result = createSource().connect(request())
    disconnect(message)
    await expect(result).rejects.toThrow(guidance)
  })
})
