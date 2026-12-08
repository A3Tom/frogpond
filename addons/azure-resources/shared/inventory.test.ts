import { describe, expect, it } from 'vitest'
import { azurePortalUrl, buildAzureHierarchy, parseInventory } from './inventory'

const subscriptionId = '11111111-1111-1111-1111-111111111111'
const tenantId = '22222222-2222-2222-2222-222222222222'
const scope = `/subscriptions/${subscriptionId}`
const groupId = `${scope}/resourceGroups/Work`
const serverId = `${groupId}/providers/Microsoft.Sql/servers/work-sql`
const catalog = {
  version: 1,
  subscriptions: [{ id: subscriptionId, tenantId, name: 'Work' }],
  resources: [
    { id: `${serverId}/databases/reporting`, name: 'reporting', type: 'Microsoft.Sql/servers/databases' },
    { id: `${scope}/providers/Microsoft.Authorization/policyAssignments/work-policy`, name: 'work-policy', type: 'Microsoft.Authorization/policyAssignments' },
    { id: `${serverId}/providers/Microsoft.Insights/diagnosticSettings/default`, name: 'default', type: 'Microsoft.Insights/diagnosticSettings' },
    { id: serverId, name: 'work-sql', type: 'Microsoft.Sql/servers' },
    { id: groupId, name: 'Work', type: 'Microsoft.Resources/resourceGroups' },
    { id: `${scope}/resourceGroups/Scoped/providers/Microsoft.Web/sites/work-web`, name: 'work-web', type: 'Microsoft.Web/sites' },
    { id: `${scope}/resourceGroups/Empty`, name: 'Empty', type: 'Microsoft.Resources/resourceGroups' },
  ],
  issues: [],
}

describe('Azure inventory', () => {
  it('groups nested ARM resources, subscription resources, and groups without a separate group record', () => {
    const [node] = buildAzureHierarchy(parseInventory(catalog))
    expect(node?.groups.map(group => group.name)).toEqual(['Empty', 'Scoped', 'Work'])
    expect(node?.groups[0]?.resources).toEqual([])
    expect(node?.groups[1]?.resources[0]?.resource.name).toBe('work-web')
    expect(node?.groups[2]?.resources).toMatchObject([{ resource: { id: serverId }, children: [
      { resource: { name: 'default' } }, { resource: { name: 'reporting' } },
    ] }])
    expect(node?.resources[0]?.resource.name).toBe('work-policy')
  })

  it('validates response versions, ownership, and case-insensitive duplicate IDs', () => {
    expect(() => parseInventory({ ...catalog, version: 2 })).toThrow('unsupported inventory')
    expect(() => parseInventory({ ...catalog, subscriptions: [] })).toThrow('unsupported inventory')
    expect(() => parseInventory({ ...catalog, resources: [catalog.resources[0], { ...catalog.resources[0], id: catalog.resources[0]!.id.toUpperCase() }] })).toThrow('unsupported inventory')
    expect(() => parseInventory({ ...catalog, resources: [{ id: `${serverId}/databases`, name: 'reporting', type: 'Microsoft.Sql/servers/databases' }] })).toThrow('unsupported inventory')
  })

  it('keeps ARM path separators while encoding each segment in a tenant-qualified Portal URL', () => {
    expect(azurePortalUrl(tenantId, `${groupId}/providers/Microsoft.Web/sites/a b+#?`)).toBe(
      `https://portal.azure.com/#@${tenantId}/resource${groupId}/providers/Microsoft.Web/sites/a%20b%2B%23%3F/overview`,
    )
  })
})
