import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PanelAction, PluginContext, SafeConnection, ViewContext } from '../../../src/plugins/sdk'
import { AZURE_SOURCE_ID, type AzureCatalog } from '../shared/inventory'
import AzureView from './AzureView.vue'
import type { AzureInventory, AzureInventorySnapshot } from './inventory'

const subscription = '00000000-0000-4000-8000-000000000001'
const emptySubscription = '00000000-0000-4000-8000-000000000002'
const tenant = '00000000-0000-4000-8000-000000000003'
const group = `/subscriptions/${subscription}/resourceGroups/Tools`
const parent = `${group}/providers/Microsoft.Sql/servers/app-server`
const database = `${parent}/databases/work`
const primary: SafeConnection = { id: 'main', name: 'Work', sourceId: AZURE_SOURCE_ID, status: 'connected', revision: 1 }
const catalog: AzureCatalog = {
  version: 1,
  subscriptions: [
    { id: subscription, tenantId: tenant, name: 'Development', state: 'Enabled' },
    { id: emptySubscription, tenantId: tenant, name: 'Sandbox', state: 'Enabled' },
  ],
  resources: [
    { id: group, name: 'Tools', type: 'Microsoft.Resources/resourceGroups' },
    { id: `${group}-empty`, name: 'Tools-empty', type: 'Microsoft.Resources/resourceGroups' },
    { id: parent, name: 'app-server', type: 'Microsoft.Sql/servers' },
    { id: database, name: 'app-server/work', type: 'Microsoft.Sql/servers/databases', location: 'uksouth' },
  ],
  issues: [],
}
const ready: AzureInventorySnapshot = { connections: [{ connection: primary, inventory: catalog }] }
let wrapper: VueWrapper | undefined
afterEach(() => { wrapper?.unmount(); wrapper = undefined })

function setup() {
  let connectionChanged: (() => void) | undefined
  let actions: PanelAction[] = []
  const unsubscribe = vi.fn()
  const signal = new AbortController().signal
  const context: PluginContext = {
    id: 'az',
    signal,
    storage: { read: fallback => fallback, write: vi.fn(), subscribe: () => vi.fn() },
    connections: {
      list: () => [primary],
      subscribe(listener) { connectionChanged = listener; return unsubscribe },
    },
    query: vi.fn(),
    openPanel: vi.fn(),
    reportError: vi.fn(),
  }
  const view: ViewContext = {
    kind: 'panel',
    signal,
    reportError: vi.fn(),
    setPanelActions(next) { actions = next },
  }
  const load = vi.fn<AzureInventory['load']>().mockResolvedValue(ready)
  return {
    load,
    unsubscribe,
    changeConnections: () => connectionChanged?.(),
    actions: () => actions,
    open() {
      wrapper = mount(AzureView, { props: { context, view, inventory: { load } } })
      return wrapper
    },
  }
}

describe('Azure Resources drawer', () => {
  it('opens nested resource groups and ARM resources without losing descendant expansion', async () => {
    const panel = setup().open()
    await flushPromises()
    const openSubscription = panel.get('button[title="Development"]')
    expect(openSubscription.attributes('aria-expanded')).toBe('false')
    expect(panel.text()).toContain('Sandbox')
    expect(panel.text()).not.toContain('app-server')

    await openSubscription.trigger('click')
    expect(panel.text()).toContain('Tools-empty')
    expect(panel.text()).toContain('No visible resources')
    await panel.get('button[title="Tools"]').trigger('click')
    await panel.get('button[title="app-server"]').trigger('click')
    expect(panel.get('a[title="work"]').attributes('href')).toBe(`https://portal.azure.com/#@${tenant}/resource${database}/overview`)
    expect(panel.get('a[title="work"]').attributes('rel')).toBe('noopener noreferrer')

    await openSubscription.trigger('click')
    expect(panel.find('a[title="work"]').exists()).toBe(false)
    await openSubscription.trigger('click')
    expect(panel.find('a[title="work"]').exists()).toBe(true)
  })

  it('refreshes from the panel header and shows partial, stale and disconnected status alongside usable data', async () => {
    const fixture = setup()
    const panel = fixture.open()
    await flushPromises()
    expect(fixture.actions()[0]).toMatchObject({ label: 'Refresh Azure resources', disabled: false })
    fixture.load.mockResolvedValueOnce({
      connections: [
        {
          connection: primary,
          inventory: { ...catalog, issues: [{ message: 'Some Sandbox resources could not be listed.', subscriptionIds: [emptySubscription] }] },
          error: 'Azure inventory could not be refreshed.',
        },
        { connection: { ...primary, id: 'personal', name: 'Personal', status: 'disconnected' } },
      ],
    })
    await fixture.actions()[0]!.onClick()
    await flushPromises()
    expect(fixture.load).toHaveBeenLastCalledWith(expect.objectContaining({ refresh: true }))
    expect(panel.text()).toContain('Showing the last loaded Azure inventory.')
    expect(panel.text()).toContain('Some Sandbox resources could not be listed.')
    expect(panel.text()).toContain('Reconnect Personal in Customize.')
    expect(panel.text()).toContain('Development')
  })

  it('cancels superseded or unmounted reads and ignores late inventory updates', async () => {
    const fixture = setup()
    let finish!: (snapshot: AzureInventorySnapshot) => void
    fixture.load.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const panel = fixture.open()
    expect(panel.text()).toContain('Loading Azure resources')
    fixture.load.mockResolvedValueOnce({ connections: [] })
    fixture.changeConnections()
    expect(fixture.load.mock.calls[0]![0].signal.aborted).toBe(true)
    finish(ready)
    await flushPromises()
    expect(panel.text()).not.toContain('Development')
    expect(panel.text()).toContain('Add an Azure Resource Manager connection')
    panel.unmount()
    wrapper = undefined
    expect(fixture.unsubscribe).toHaveBeenCalledOnce()
    expect(fixture.load.mock.calls[1]![0].signal.aborted).toBe(true)
  })
})
