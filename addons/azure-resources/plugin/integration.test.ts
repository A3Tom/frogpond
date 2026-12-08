import { afterEach, expect, it, vi } from 'vitest'
import { createPlugin as createFinder } from '../../fuzzy-finder/index'
import { createPluginRuntime } from '../../../src/plugins/runtime'
import type { InstalledPackage, PluginMetadata, SourceMetadata } from '../../../src/plugins/sdk'
import finderMetadata from '../../fuzzy-finder/frogpond.json'
import sourceMetadata from '../source/frogpond.json'
import { createSource, NATIVE_HOST } from '../source/index'
import azureMetadata from './frogpond.json'
import { createPlugin as createAzure } from './index'

const catalogTools = vi.hoisted(() => ({ loadCatalog: vi.fn(), loadSource: vi.fn(), importPackage: vi.fn() }))
vi.mock('../../../src/plugins/catalog', () => ({ ...catalogTools, packageUrl: () => '/addon.css' }))

const subscriptionId = '00000000-0000-4000-8000-000000000001'
const tenantId = '00000000-0000-4000-8000-000000000002'
const groupId = `/subscriptions/${subscriptionId}/resourceGroups/Tools`
const resourceId = `${groupId}/providers/Microsoft.Storage/storageAccounts/myarchive`
const packages = [azureMetadata as PluginMetadata, finderMetadata as PluginMetadata, sourceMetadata as SourceMetadata]
  .map((metadata): InstalledPackage => ({ ...metadata, path: `addons/${metadata.id}/`, revision: 'test' }))

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('opens the installed Azure drawer and searches the same inventory via /az in Fuzzy Find', async () => {
  vi.stubGlobal('navigator', { locks: { request: async (_name: string, _options: unknown, work: () => unknown) => work() } })
  const nativeRequests: string[] = []
  const connectNative = vi.fn(() => {
    const listeners = new Set<(message: unknown) => void>()
    const send = (kind: string, entries?: unknown[]) => {
      for (const listener of listeners) listener({ version: 1, kind, entries })
    }
    return {
      onMessage: {
        addListener(listener: (message: unknown) => void) { listeners.add(listener) },
        removeListener(listener: (message: unknown) => void) { listeners.delete(listener) },
      },
      onDisconnect: { addListener: vi.fn(), removeListener: vi.fn() },
      disconnect: vi.fn(),
      postMessage({ action }: { action: string }) {
        nativeRequests.push(action)
        if (action === 'inventory') {
          send('subscriptions', [{ id: subscriptionId, tenantId, name: 'Development' }])
          send('resources', [
            { id: groupId, name: 'Tools', type: 'microsoft.resources/subscriptions/resourcegroups' },
            { id: resourceId, name: 'myarchive', type: 'microsoft.storage/storageaccounts', location: 'uksouth' },
          ])
        }
        send('done')
      },
    }
  })
  vi.stubGlobal('chrome', { runtime: { connectNative } })
  catalogTools.loadCatalog.mockResolvedValue({ version: 1, packages })
  catalogTools.loadSource.mockImplementation(async () => createSource())
  catalogTools.importPackage.mockImplementation(async ({ id }: InstalledPackage) => ({
    createPlugin: id === azureMetadata.id ? createAzure : createFinder,
  }))
  const runtime = createPluginRuntime()
  const panel = document.createElement('div')
  const finder = document.createElement('div')
  document.body.append(panel, finder)
  const signal = new AbortController().signal

  try {
    await runtime.initialize()
    await runtime.broker.create(sourceMetadata.id, 'Work', {})
    runtime.updatePreferences(azureMetadata.id, { enabled: true })
    runtime.updatePreferences(finderMetadata.id, { enabled: true })

    await runtime.mount(azureMetadata.id, 'panel', panel, signal)
    await vi.waitFor(() => expect(panel.textContent).toContain('Development'))
    panel.querySelector<HTMLButtonElement>('button[title="Development"]')!.click()
    await vi.waitFor(() => expect(panel.textContent).toContain('Tools'))

    await runtime.mount(finderMetadata.id, 'panel', finder, signal)
    const input = finder.querySelector('input')!
    input.value = '/az storage uksouth'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.waitFor(() => expect(finder.querySelector('.fuzzy-result')?.textContent).toContain('myarchive'))
    expect(finder.querySelector('.fuzzy-result')?.getAttribute('href')).toBe(`https://portal.azure.com/#@${tenantId}/resource${resourceId}/overview`)
    expect(nativeRequests).toEqual(['check', 'inventory'])
    expect(connectNative.mock.calls).toEqual([[NATIVE_HOST], [NATIVE_HOST]])
  } finally {
    runtime.dispose()
    panel.remove()
    finder.remove()
  }
})
