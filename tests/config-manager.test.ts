import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ConfigManager from '../src/components/ConfigManager.vue'
import { applyConfigManifest, createConfigManifest } from '../src/services/configManifest'
import { writeRecord } from '../src/plugins/records'
import type { Workspace } from '../src/types'

vi.mock('../src/services/configManifest', async importOriginal => ({
  ...await importOriginal<typeof import('../src/services/configManifest')>(),
  applyConfigManifest: vi.fn(),
}))

const workspace: Workspace = {
  version: 1, activeListId: 'today', lists: [{ id: 'today', name: 'Today', tasks: [
    { id: 'task', title: 'Keep my configuration', completed: false, createdAt: '2026-11-28T12:00:00.000Z' },
  ] }],
  settings: {
    name: 'Alex', clockFormat: '24', showSeconds: false, showGreeting: true,
    showQuote: true, showTodos: true, todoPosition: 'right', clockPosition: 'center', overlay: 0.24,
    customizeIconOnly: false, locationIconOnly: false, todoIconOnly: false, frogpondIconOnly: false,
  },
  photoOffset: 0, photoDate: '2026-11-28',
}
let wrapper: VueWrapper | undefined
function openManager() {
  wrapper = mount(ConfigManager, { props: { workspace: structuredClone(workspace), installedPackageIds: [], applyManifest: applyConfigManifest } })
  return wrapper
}
async function chooseFile(contents: string, name = 'frogpond-config.json') {
  const input = wrapper!.get<HTMLInputElement>('input[type="file"]')
  Object.defineProperty(input.element, 'files', { configurable: true, value: [new File([contents], name, { type: 'application/json' })] })
  await input.trigger('change')
  await vi.waitFor(() => expect(wrapper!.attributes('aria-busy')).toBe('false'))
}
function button(text: string) {
  return wrapper!.findAll('button').find(candidate => candidate.text() === text)!
}
beforeEach(() => {
  localStorage.clear()
  vi.mocked(applyConfigManifest).mockReset().mockResolvedValue(undefined)
})
afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('configuration controls', () => {
  it('downloads a manifest with the live workspace and excludes connection credentials', async () => {
    writeRecord('credentials.connection', { token: 'test-only-secret' })
    let exportedBlob: Blob | undefined
    const createObjectURL = vi.fn((blob: Blob) => { exportedBlob = blob; return 'blob:config-download' })
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createObjectURL
      static revokeObjectURL = vi.fn()
    })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    openManager()
    await button('Export manifest').trigger('click')
    expect(click).toHaveBeenCalledOnce()
    expect(document.querySelector('a[download]')).toBeNull()
    const exported = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
      reader.readAsText(exportedBlob!)
    })
    expect(JSON.parse(exported).workspace.settings.name).toBe('Alex')
    expect(JSON.parse(exported).workspace.lists[0].tasks[0].title).toBe('Keep my configuration')
    expect(exported).not.toContain('test-only-secret')
    expect(wrapper!.get('[role="status"]').text()).toContain('Manifest exported')
  })

  it('previews a valid import and allows cancelling before replacing anything', async () => {
    const contents = createConfigManifest(workspace)
    openManager()
    await chooseFile(contents)
    expect(wrapper!.get('.config-preview').text()).toContain('1 list · 1 task · 0 plugins · 0 connections')
    expect(wrapper!.get('.config-preview').text()).toContain('This replaces your current settings')
    expect(applyConfigManifest).not.toHaveBeenCalled()
    await button('Cancel').trigger('click')
    expect(wrapper!.find('.config-preview').exists()).toBe(false)
    expect(applyConfigManifest).not.toHaveBeenCalled()
  })

  it('rejects malformed files without offering to apply them', async () => {
    openManager()
    await chooseFile('{bad json')
    expect(wrapper!.find('[role="alert"]').exists()).toBe(true)
    expect(wrapper!.find('.config-preview').exists()).toBe(false)
    expect(applyConfigManifest).not.toHaveBeenCalled()
  })

  it('keeps a failed import reviewable and lets the app apply a retry', async () => {
    vi.mocked(applyConfigManifest).mockRejectedValueOnce(new Error('Browser storage is full. Your configuration was kept.'))
    openManager()
    await chooseFile(createConfigManifest(workspace))
    await button('Replace current configuration').trigger('click')
    await flushPromises()
    expect(wrapper!.get('[role="alert"]').text()).toContain('Your configuration was kept')
    expect(wrapper!.find('.config-preview').exists()).toBe(true)
    await button('Replace current configuration').trigger('click')
    await flushPromises()
    expect(wrapper!.find('[role="alert"]').exists()).toBe(false)
    expect(applyConfigManifest).toHaveBeenCalledTimes(2)
  })

  it('cancels a waiting import when Customize closes', async () => {
    let signal: AbortSignal | undefined
    vi.mocked(applyConfigManifest).mockImplementation((_manifest, importSignal) => {
      signal = importSignal
      return new Promise((_resolve, reject) => importSignal?.addEventListener('abort', () => reject(new DOMException('Closed', 'AbortError')), { once: true }))
    })
    openManager()
    await chooseFile(createConfigManifest(workspace))
    await button('Replace current configuration').trigger('click')
    expect(signal?.aborted).toBe(false)
    wrapper!.unmount()
    wrapper = undefined
    expect(signal?.aborted).toBe(true)
    await flushPromises()
  })
})
