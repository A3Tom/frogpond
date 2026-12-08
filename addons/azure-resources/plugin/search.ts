import type { SearchItem, SearchRequest, SearchResponse } from '../../../src/plugins/sdk'
import { azurePortalUrl, buildAzureHierarchy, type AzureResourceNode, type AzureSubscription } from '../shared/inventory'
import type { AzureInventory, AzureInventorySnapshot } from './inventory'

const MAX_ITEMS = 10_000

function safeLabel(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ')
}

function searchSnapshot(snapshot: AzureInventorySnapshot): SearchResponse {
  const items: SearchItem[] = []
  const errors: string[] = []
  let truncated = false

  for (const { connection, inventory, error } of snapshot.connections) {
    const connectionName = safeLabel(connection.name)
    if (error) errors.push(`${connectionName}: ${safeLabel(error)}${inventory ? ' Showing the last available resources.' : ''}`)
    if (!inventory) continue
    for (const issue of inventory.issues) errors.push(`${connectionName}: ${issue.message}`)

    function add(subscription: AzureSubscription, id: string, name: string, description: string, keywords: string[]) {
      if (items.length === MAX_ITEMS) { truncated = true; return }
      const url = azurePortalUrl(subscription.tenantId, id)
      items.push({
        id: JSON.stringify([connection.id, id.toLowerCase()]),
        title: name.slice(0, 4096),
        description: description.slice(0, 8192),
        keywords: [...new Set([id, subscription.id, subscription.name, connectionName, ...keywords])].map(value => value.slice(0, 4096)),
        ...(url.length <= 4096 ? { url } : {}),
      })
    }

    function addResources(subscription: AzureSubscription, groupName: string | undefined, nodes: AzureResourceNode[]) {
      const pending = [...nodes].reverse()
      while (pending.length) {
        const { resource, children } = pending.pop()!
        const description = [resource.type, resource.location, groupName, subscription.name, connectionName].filter(Boolean).join(' · ')
        add(subscription, resource.id, resource.name, description, [resource.type, ...(resource.location ? [resource.location] : []), ...(groupName ? [groupName] : [])])
        for (let index = children.length - 1; index >= 0; index--) pending.push(children[index]!)
      }
    }

    for (const { subscription, groups, resources } of buildAzureHierarchy(inventory)) {
      add(subscription, `/subscriptions/${subscription.id}`, subscription.name, `Subscription · ${connectionName}`, ['Azure subscription'])
      addResources(subscription, undefined, resources)
      for (const group of groups) {
        add(subscription, group.id, group.name, `Resource group · ${subscription.name} · ${connectionName}`, ['Azure resource group'])
        addResources(subscription, group.name, group.resources)
      }
    }
  }

  if (truncated) errors.unshift('Fuzzy Find can search the first 10,000 Azure entries. Open Azure Resources to browse the rest.')
  if (!snapshot.connections.length) errors.push('Add and select an Azure Resource Manager connection in Customize.')
  return { items, ...(errors.length ? { error: errors.join(' ').slice(0, 4000) } : {}) }
}

export function createAzureSearch(inventory: AzureInventory) {
  return async (request: SearchRequest): Promise<SearchResponse> => {
    const snapshot = await inventory.load({
      signal: request.signal,
      refresh: request.refresh,
      onUpdate: request.onUpdate ? snapshot => request.onUpdate?.(searchSnapshot(snapshot)) : undefined,
    })
    return searchSnapshot(snapshot)
  }
}
