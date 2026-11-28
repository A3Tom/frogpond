import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ConnectionManager from '../src/components/ConnectionManager.vue'
import { ConnectionBroker } from '../src/plugins/connections'
import { writeRecord } from '../src/plugins/records'
import type { InstalledSource } from '../src/plugins/sdk'

const source: InstalledSource = {
  id: 'demo.source', kind: 'data-source', name: 'Demo', version: '1', apiVersion: 1, entry: 'index.js', path: 'addons/demo.source/', revision: 'first-build', capabilities: ['items'], fields: [],
}
beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('navigator', { locks: { request: async (_name: string, _options: LockOptions, callback: () => unknown) => callback() } })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('connection management', () => {
  it('lets failed and missing-source connections be deleted while preserving other connections', async () => {
    writeRecord('connection.failed', { version: 1, id: 'failed', sourceId: source.id, name: 'Failed setup', config: {}, revision: 1, connected: false })
    writeRecord('connection.unavailable', { version: 1, id: 'unavailable', sourceId: 'missing.source', name: 'Unavailable source', config: {}, revision: 1, connected: true })
    const broker = new ConnectionBroker(() => [source], async () => ({ connect: async () => {}, query: async () => null }))
    const wrapper = mount(ConnectionManager, { props: { sources: [source], broker } })
    try {
      await flushPromises()
      await wrapper.get('[aria-label="Delete Failed setup"]').trigger('click')
      await flushPromises()
      expect(broker.get('failed')).toBeNull()
      expect(wrapper.text()).not.toContain('Failed setup')
      expect(broker.get('unavailable')).not.toBeNull()
      await wrapper.get('[aria-label="Delete Unavailable source"]').trigger('click')
      await flushPromises()
      expect(broker.list()).toEqual([])
      expect(wrapper.text()).toContain('Add a named connection')
    } finally { wrapper.unmount(); broker.dispose() }
  })
})
