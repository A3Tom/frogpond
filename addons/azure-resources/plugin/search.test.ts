import { describe, expect, it, vi } from 'vitest'
import { parseSearchResponse } from '../../../src/plugins/search'
import type { PluginContext, QueryResult, SafeConnection, SearchResponse } from '../../../src/plugins/sdk'
import { parseQuery, rankResults } from '../../fuzzy-finder/model'
import { AZURE_INVENTORY_CAPABILITY, AZURE_SOURCE_ID, type AzureCatalog } from '../shared/inventory'
import { createAzureInventory } from './inventory'
import { createAzureSearch } from './search'

const subscriptionId = '11111111-1111-1111-1111-111111111111'
const tenantId = '22222222-2222-2222-2222-222222222222'
const resourceId = `/subscriptions/${subscriptionId}/resourceGroups/Shared/providers/Microsoft.Web/sites/intranet`
const account = (id: string): SafeConnection => ({ id, sourceId: AZURE_SOURCE_ID, name: id, status: 'connected', revision: 1 })
const catalog: AzureCatalog = {
  version: 1,
  subscriptions: [{ id: subscriptionId, name: 'Engineering', tenantId }],
  resources: [{ id: resourceId, name: 'intranet', type: 'Microsoft.Web/sites', location: 'westeurope' }],
  issues: [],
}
const fresh = (connectionId: string): QueryResult => ({ connectionId, status: 'fresh', data: catalog, fetchedAt: 42 })

function plugin(connections: SafeConnection[]) {
  const activation = new AbortController()
  const query = vi.fn<PluginContext['query']>(async connectionId => fresh(connectionId))
  const context: PluginContext = {
    id: 'az', signal: activation.signal, query,
    connections: { list: () => [...connections], subscribe: () => () => {} },
    storage: { read: fallback => fallback, write: () => {}, subscribe: () => () => {} },
    openPanel: () => {}, reportError: () => {},
  }
  return { query, inventory: createAzureInventory(context), connections }
}

describe('Azure search provider', () => {
  it('uses the existing /az scope and matches the name, type, group, subscription, and region', async () => {
    const first = account('A')
    const second = account('B')
    const fixture = plugin([first, second])
    const response = await createAzureSearch(fixture.inventory)({ signal: new AbortController().signal })
    const providers = [{ id: 'az', name: 'Azure Resources' }]
    const parsed = parseQuery('/AZ intranet shared engineering westeurope Microsoft.Web', providers)
    expect(parsed.providerId).toBe('az')
    const matches = rankResults(parsed.term, providers, [{ providerId: 'az', ...parseSearchResponse(response) }])
    expect(matches).toHaveLength(2)
    expect(matches[0]?.id).not.toBe(matches[1]?.id)
    expect(matches.every(item => item.url === `https://portal.azure.com/#@${tenantId}/resource${resourceId}/overview`)).toBe(true)
    expect(fixture.query).toHaveBeenCalledWith(first.id, AZURE_INVENTORY_CAPABILITY, {}, expect.objectContaining({ signal: expect.any(AbortSignal) }))
  })

  it('keeps usable stale items and reports an independent connection failure on refresh', async () => {
    const fixture = plugin([account('A'), account('B')])
    const signal = new AbortController().signal
    await fixture.inventory.load({ signal })
    fixture.query.mockImplementation(async (id, _, __, options) => {
      if (id === 'A') return fresh(id)
      options?.onStale?.({ ...fresh(id), status: 'stale' })
      return { connectionId: id, status: 'error', error: 'Sign in again.' }
    })
    const updates = vi.fn<(response: SearchResponse | SearchResponse['items']) => void>()
    const response = await createAzureSearch(fixture.inventory)({ signal, refresh: true, onUpdate: updates })
    expect(updates).toHaveBeenCalledWith(expect.objectContaining({ items: expect.arrayContaining([expect.objectContaining({ title: 'intranet' })]) }))
    expect(response.items.filter(item => item.title === 'intranet')).toHaveLength(2)
    expect(response.error).toContain('B: Sign in again. Showing the last available resources.')
    expect(fixture.query).toHaveBeenCalledWith('B', AZURE_INVENTORY_CAPABILITY, {}, expect.objectContaining({ refresh: true, seenAt: 42 }))
  })

  it('keeps earlier resources only in transiently incomplete scopes for the same tenant', async () => {
    const fixture = plugin([account('A')])
    const signal = new AbortController().signal
    const tenantChanged = '33333333-3333-3333-3333-333333333333'
    const denied = '44444444-4444-4444-4444-444444444444'
    const recovered = '55555555-5555-5555-5555-555555555555'
    const subscriptions = [subscriptionId, tenantChanged, denied, recovered].map(id => ({ id, name: id, tenantId }))
    const data: AzureCatalog = {
      ...catalog, subscriptions,
      resources: subscriptions.map(subscription => ({ id: resourceId.replace(subscriptionId, subscription.id), name: subscription.id, type: 'Microsoft.Web/sites' })),
    }
    fixture.query.mockResolvedValueOnce({ ...fresh('A'), data })
    await fixture.inventory.load({ signal })

    const partial: AzureCatalog = {
      ...catalog,
      subscriptions: subscriptions.map(subscription => subscription.id === tenantChanged ? { ...subscription, tenantId: denied } : subscription),
      resources: [],
      issues: [
        { subscriptionIds: [subscriptionId, tenantChanged], message: 'Azure temporarily limited resource reads.', retainPrevious: true },
        { subscriptionIds: [denied], message: 'Azure denied the resource read.' },
      ],
    }
    fixture.query.mockResolvedValueOnce({ ...fresh('A'), data: partial, fetchedAt: 43 })
    const result = await fixture.inventory.load({ signal, refresh: true })
    expect(result.connections[0]?.inventory?.resources.map(resource => resource.id)).toEqual([resourceId])
    expect(result.connections[0]?.inventory?.issues.at(-1)).toEqual({
      subscriptionIds: [subscriptionId], message: 'Some resources are from an earlier successful read.',
    })
  })

  it('never publishes a superseded account revision or an update after cancellation', async () => {
    const fixture = plugin([account('A')])
    await fixture.inventory.load({ signal: new AbortController().signal })
    const controller = new AbortController()
    let complete!: (value: QueryResult) => void
    fixture.query.mockImplementation(() => new Promise<QueryResult>(resolve => { complete = resolve }))
    const updates = vi.fn()
    const search = createAzureSearch(fixture.inventory)
    const pending = search({ signal: controller.signal, onUpdate: updates })
    expect(updates).toHaveBeenCalledTimes(1)
    fixture.connections[0] = { ...account('A'), revision: 2 }
    complete(fresh('A'))
    expect((await pending).items).toEqual([])
    const aborted = search({ signal: controller.signal, onUpdate: updates })
    expect(updates).toHaveBeenLastCalledWith({ items: [] })
    const delivered = updates.mock.calls.length
    controller.abort()
    complete(fresh('A'))
    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' })
    expect(updates).toHaveBeenCalledTimes(delivered)
  })
})
