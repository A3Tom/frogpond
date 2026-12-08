export const AZURE_SOURCE_ID = 'azure.resource-manager'
export const AZURE_INVENTORY_CAPABILITY = 'azure-inventory'

export type AzureSubscription = { id: string; tenantId: string; name: string; state?: string }
export type AzureResource = { id: string; name: string; type: string; location?: string }
export type AzureInventoryIssue = { subscriptionIds: string[]; message: string; retainPrevious?: true }
export type AzureCatalog = {
  version: 1
  subscriptions: AzureSubscription[]
  resources: AzureResource[]
  issues: AzureInventoryIssue[]
}

type ArmPath = {
  subscriptionId: string
  groupId?: string
  groupName?: string
  resourceAncestors: string[]
  kind: 'subscription' | 'group' | 'resource'
}

const guid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const segment = /^(?!\.{1,2}$)[^/\u0000-\u001f\u007f\p{Surrogate}]+$/u
const control = /[\u0000-\u001f\u007f]/u

function armPath(id: string): ArmPath | undefined {
  const parts = id.split('/')
  const [, scope, subscriptionId] = parts
  if (parts[0] !== '' || scope?.toLowerCase() !== 'subscriptions' || !subscriptionId || !guid.test(subscriptionId) || !parts.slice(3).every(part => segment.test(part))) return

  const base = { subscriptionId, resourceAncestors: [] as string[] }
  if (parts.length === 3) return { ...base, kind: 'subscription' }

  const groupName = parts[3]?.toLowerCase() === 'resourcegroups' ? parts[4] : undefined
  const groupId = groupName ? parts.slice(0, 5).join('/') : undefined
  let cursor = groupId ? 5 : 3
  if (groupId && cursor === parts.length) return { ...base, groupId, groupName, kind: 'group' }
  while (cursor < parts.length) {
    if (parts[cursor]?.toLowerCase() !== 'providers' || cursor + 3 >= parts.length) return
    cursor += 2
    do {
      if (cursor + 1 >= parts.length) return
      cursor += 2
      if (cursor < parts.length) base.resourceAncestors.push(parts.slice(0, cursor).join('/'))
    } while (cursor < parts.length && parts[cursor]?.toLowerCase() !== 'providers')
  }
  return { ...base, groupId, groupName, kind: 'resource' }
}

function invalid(): never { throw new Error('Azure returned an unsupported inventory response.') }
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}
function requiredString(value: unknown, max = 4096): string {
  return typeof value === 'string' && value.trim() && value.length <= max && !control.test(value) ? value : invalid()
}
function optionalString(value: unknown): string | undefined {
  return value === undefined ? undefined : requiredString(value)
}
function guidString(value: unknown): string {
  const id = requiredString(value, 36)
  return guid.test(id) ? id : invalid()
}

export function parseInventory(value: unknown): AzureCatalog {
  const catalog = record(value)
  if (catalog.version !== 1 || !Array.isArray(catalog.subscriptions) || !Array.isArray(catalog.resources) || !Array.isArray(catalog.issues)) return invalid()

  const subscriptionIds = new Set<string>()
  const subscriptions = catalog.subscriptions.map((value: unknown): AzureSubscription => {
    const subscription = record(value)
    const id = guidString(subscription.id)
    const key = id.toLowerCase()
    if (subscriptionIds.has(key)) return invalid()
    subscriptionIds.add(key)
    const state = optionalString(subscription.state)
    return { id, tenantId: guidString(subscription.tenantId), name: requiredString(subscription.name), ...(state ? { state } : {}) }
  })

  const resourceIds = new Set<string>()
  const resources = catalog.resources.map((value: unknown): AzureResource => {
    const resource = record(value)
    const id = requiredString(resource.id)
    const key = id.toLowerCase()
    const path = armPath(id)
    if (!path || path.kind === 'subscription' || !subscriptionIds.has(path.subscriptionId.toLowerCase()) || resourceIds.has(key)) return invalid()
    resourceIds.add(key)
    const location = optionalString(resource.location)
    return { id, name: requiredString(resource.name), type: requiredString(resource.type), ...(location ? { location } : {}) }
  })

  const issues = catalog.issues.map((value: unknown): AzureInventoryIssue => {
    const item = record(value)
    if (!Array.isArray(item.subscriptionIds)) return invalid()
    const ids = item.subscriptionIds.map(guidString)
    if (ids.some(id => !subscriptionIds.has(id.toLowerCase())) || (item.retainPrevious !== undefined && item.retainPrevious !== true)) return invalid()
    return { subscriptionIds: ids, message: requiredString(item.message, 4000), ...(item.retainPrevious ? { retainPrevious: true } : {}) }
  })
  return { version: 1, subscriptions, resources, issues }
}

export function retainIncompleteResources(inventory: AzureCatalog, previous?: AzureCatalog): AzureCatalog {
  if (!previous || !inventory.issues.some(issue => issue.retainPrevious)) return inventory

  const transient = new Set(inventory.issues.filter(issue => issue.retainPrevious).flatMap(issue => issue.subscriptionIds.map(id => id.toLowerCase())))
  const blocked = new Set(inventory.issues.filter(issue => !issue.retainPrevious).flatMap(issue => issue.subscriptionIds.map(id => id.toLowerCase())))
  const oldTenants = new Map(previous.subscriptions.map(subscription => [subscription.id.toLowerCase(), subscription.tenantId.toLowerCase()]))
  const eligible = new Set(inventory.subscriptions.filter(subscription => {
    const id = subscription.id.toLowerCase()
    return transient.has(id) && !blocked.has(id) && oldTenants.get(id) === subscription.tenantId.toLowerCase()
  }).map(subscription => subscription.id.toLowerCase()))
  const delivered = new Set(inventory.resources.map(resource => resource.id.toLowerCase()))
  const retainedSubscriptions = new Set<string>()
  const retained = previous.resources.filter(resource => {
    const id = armPath(resource.id)!.subscriptionId.toLowerCase()
    if (!eligible.has(id) || delivered.has(resource.id.toLowerCase())) return false
    retainedSubscriptions.add(id)
    return true
  })
  if (!retained.length) return inventory
  return {
    ...inventory,
    resources: [...inventory.resources, ...retained],
    issues: [...inventory.issues, {
      subscriptionIds: [...retainedSubscriptions], message: 'Some resources are from an earlier successful read.',
    }],
  }
}

export type AzureResourceNode = { resource: AzureResource; children: AzureResourceNode[] }
export type AzureGroupNode = { id: string; name: string; resources: AzureResourceNode[] }
export type AzureSubscriptionNode = { subscription: AzureSubscription; groups: AzureGroupNode[]; resources: AzureResourceNode[] }

export function buildAzureHierarchy(catalog: AzureCatalog): AzureSubscriptionNode[] {
  const subscriptions = new Map(catalog.subscriptions.map(subscription => [subscription.id.toLowerCase(), {
    subscription, groups: [], resources: [],
  } as AzureSubscriptionNode]))
  const groups = new Map<string, AzureGroupNode>()
  const resources = new Map<string, AzureResourceNode>()
  const rows = catalog.resources
    .map(resource => ({ resource, path: armPath(resource.id)! }))
    .sort((a, b) => a.resource.name.localeCompare(b.resource.name) || a.resource.id.localeCompare(b.resource.id))
  for (const { resource, path } of rows) {
    const key = resource.id.toLowerCase()
    if (path.kind === 'group') {
      const node = { id: resource.id, name: resource.name, resources: [] }
      groups.set(key, node)
      subscriptions.get(path.subscriptionId.toLowerCase())!.groups.push(node)
    } else resources.set(key, { resource, children: [] })
  }

  for (const { resource, path } of rows) {
    if (path.kind === 'group') continue
    const node = resources.get(resource.id.toLowerCase())!
    const parentId = path.resourceAncestors.reverse().find(id => resources.has(id.toLowerCase()))
    if (parentId) {
      resources.get(parentId.toLowerCase())!.children.push(node)
      continue
    }

    const subscription = subscriptions.get(path.subscriptionId.toLowerCase())!
    if (!path.groupId || !path.groupName) {
      subscription.resources.push(node)
      continue
    }

    const key = path.groupId.toLowerCase()
    let group = groups.get(key)
    if (!group) {
      // Resource-scoped access can return a visible resource without a separate group record.
      group = { id: path.groupId, name: path.groupName, resources: [] }
      groups.set(key, group)
      subscription.groups.push(group)
    }
    group.resources.push(node)
  }

  for (const node of subscriptions.values()) node.groups.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  return [...subscriptions.values()].sort((a, b) => a.subscription.name.localeCompare(b.subscription.name) || a.subscription.id.localeCompare(b.subscription.id))
}

export function azurePortalUrl(tenantId: string, resourceId: string): string {
  return `https://portal.azure.com/#@${encodeURIComponent(tenantId)}/resource${resourceId.split('/').map(encodeURIComponent).join('/')}/overview`
}
