import assert from 'node:assert/strict'
import os from 'node:os'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { runHost } from './host.mjs'
import { checkAzure, loadInventory } from './inventory.mjs'

const main = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const guest = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const disabled = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
const tenant = 'dddddddd-dddd-dddd-dddd-dddddddddddd'
const otherTenant = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'
const previous = 'ffffffff-ffff-ffff-ffff-ffffffffffff'
const group = `/subscriptions/${main}/resourceGroups/Example`
const parent = `${group}/providers/Microsoft.Sql/servers/sql-one`
const child = `${parent}/databases/dev`
const account = (id, tenantId, extra = {}) => ({ id, tenantId, name: id, state: 'Enabled', cloudName: 'AzureCloud', user: { type: 'user', name: 'current@example.com' }, ...extra })
const littleEndian = os.endianness() === 'LE'

function nativeRequest(action) {
  const payload = Buffer.from(JSON.stringify({ version: 1, action }), 'utf8')
  const header = Buffer.alloc(4)
  if (littleEndian) header.writeUInt32LE(payload.length)
  else header.writeUInt32BE(payload.length)
  return [header, payload]
}

test('queries each visible public tenant with its own token, pages resources, and keeps partial data', async () => {
  const controller = new AbortController()
  const callOrder = []
  const runCli = async (args, signal) => {
    assert.equal(signal, controller.signal)
    if (args[1] === 'list') {
      assert.deepEqual(args, ['account', 'list', '--all'])
      return [account(main, tenant, { isDefault: true }), account(disabled, tenant, { state: 'Disabled' }), account(guest, otherTenant),
        account(tenant, tenant, { name: 'N/A(tenant level account)' }), account(otherTenant, otherTenant, { cloudName: 'AzureUSGovernment' }),
        account(previous, tenant, { user: { type: 'user', name: 'previous@example.com' } })]
    }
    const id = args[3]
    assert.deepEqual(args, ['account', 'get-access-token', '--subscription', id, '--resource', 'https://management.azure.com/'])
    return { accessToken: `opaque-${id}` }
  }
  const fetchGraph = async (url, init) => {
    assert.equal(url, 'https://management.azure.com/providers/Microsoft.ResourceGraph/resources?api-version=2024-04-01')
    assert.equal(init.method, 'POST')
    assert.equal(init.redirect, 'error')
    const { query, subscriptions, options } = JSON.parse(init.body)
    assert.match(query, /ResourceContainers/)
    assert.match(query, /order by id asc/)
    const first = subscriptions[0]
    assert.equal(init.headers.Authorization, `Bearer opaque-${first}`)
    callOrder.push([first, options.$skipToken])
    if (first === guest) return new Response('secret in provider error', { status: 403 })
    assert.deepEqual(subscriptions, [main, disabled])
    if (!options.$skipToken) return Response.json({
      data: [{ id: group, name: 'Example', type: 'Microsoft.Resources/resourceGroups' }, { id: parent, name: 'sql-one', type: 'Microsoft.Sql/servers' }],
      $skipToken: 'page-token', totalRecords: 6,
    })
    assert.equal(options.$skipToken, 'page-token')
    return Response.json({ data: [
      { id: child, name: 'dev', type: 'Microsoft.Sql/servers/databases', location: 'uksouth' },
      { id: parent.toUpperCase(), name: 'duplicate', type: 'ignored' },
      { id: `/subscriptions/${main}/providers/Microsoft.Authorization/policyAssignments/example`, name: 'example', type: 'Microsoft.Authorization/policyAssignments' },
      { id: `${group}/providers/Microsoft.Sql/servers`, name: 'malformed', type: 'Microsoft.Sql/servers' },
    ], totalRecords: 6 })
  }
  const catalog = await loadInventory(controller.signal, { runCli, fetchGraph })
  assert.deepEqual(catalog.subscriptions.map(row => [row.id, row.state]), [[main, 'Enabled'], [disabled, 'Disabled'], [guest, 'Enabled']])
  assert.deepEqual(catalog.resources.map(row => row.name), ['Example', 'sql-one', 'dev', 'example'])
  assert.deepEqual(callOrder.filter(call => call[0] === main), [[main, undefined], [main, 'page-token']])
  assert.match(catalog.issues.find(issue => issue.subscriptionIds.includes(guest)).message, /denied/)
  assert.match(catalog.issues.find(issue => issue.subscriptionIds.includes(main)).message, /incomplete/)
  assert.equal(catalog.issues.find(issue => issue.subscriptionIds.includes(guest)).retainPrevious, undefined)
  assert.equal(catalog.issues.find(issue => issue.subscriptionIds.includes(main)).retainPrevious, true)
  assert.doesNotMatch(JSON.stringify(catalog), /opaque-|secret in provider error|page-token/)
})

test('validates a usable login even if another tenant is signed out', async () => {
  const runCli = async args => {
    if (args[1] === 'list') return [account(main, tenant), account(guest, otherTenant)]
    if (args[3] === main) throw new Error('Unusable tenant with sensitive diagnostic')
    return { accessToken: 'present' }
  }
  await checkAzure(new AbortController().signal, { runCli })
  await assert.rejects(checkAzure(new AbortController().signal, { tenantId: tenant, runCli }), { code: 'token' })
  await assert.rejects(checkAzure(new AbortController().signal, { runCli: async () => [] }), { code: 'login' })
})

test('keeps subscriptions visible when paging cannot make progress', async () => {
  const catalog = await loadInventory(new AbortController().signal, {
    runCli: async args => args[1] === 'list' ? [account(main, tenant)] : { accessToken: 'present' },
    fetchGraph: async () => Response.json({ data: [{ id: group, name: 'Example', type: 'Microsoft.Resources/resourceGroups' }], $skipToken: 'repeat' }),
  })
  assert.deepEqual(catalog.resources.map(row => row.id), [group])
  assert.deepEqual(catalog.issues[0].subscriptionIds, [main])
  assert.match(catalog.issues[0].message, /incomplete/)
})

test('streams inventory replies safely within the native message size limit', async () => {
  const input = new PassThrough()
  const output = new PassThrough()
  const frames = []
  output.on('data', chunk => {
    const size = littleEndian ? chunk.readUInt32LE() : chunk.readUInt32BE()
    assert.equal(size, chunk.length - 4)
    assert.ok(size <= 512 * 1024)
    frames.push(JSON.parse(chunk.subarray(4).toString('utf8')))
  })
  for (const chunk of nativeRequest('inventory')) input.write(chunk)
  const resources = Array.from({ length: 112 }, (_, index) => ({ id: `${group}/providers/Microsoft.Sql/servers/${index}`, name: '靑'.repeat(4096) }))
  await runHost(input, output, { inventory: async () => ({ subscriptions: [{ id: main }], resources, issues: [] }) })
  assert.deepEqual(frames.map(frame => frame.kind), ['subscriptions', 'resources', 'resources', 'resources', 'done'])
  assert.deepEqual(frames.filter(frame => frame.kind === 'resources').flatMap(frame => frame.entries), resources)
})

