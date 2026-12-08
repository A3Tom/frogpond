import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execute = promisify(execFile)
export const GUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const ARM = 'https://management.azure.com'
const GRAPH = `${ARM}/providers/Microsoft.ResourceGraph/resources?api-version=2024-04-01`
const INVENTORY_QUERY = `Resources
| union (ResourceContainers | where type =~ 'microsoft.resources/subscriptions/resourcegroups')
| project id, name, type, location
| order by id asc`
const SUBSCRIPTIONS_PER_QUERY = 200
const MAX_CATALOG_CHARS = 650_000
const MAX_GRAPH_RESPONSE_BYTES = 4 * 1024 * 1024
const CONCURRENT_TENANTS = 4

const messages = {
  token: 'Azure CLI could not authorize resource reads. Run az login for this tenant and refresh.',
  denied: 'Azure denied the resource read for these subscriptions. Check your Azure read access and refresh.',
  throttled: 'Azure temporarily limited resource reads for these subscriptions. Wait a little and refresh.',
  graph: 'Azure Resource Graph could not complete the resource read for these subscriptions.',
  rejected: 'Azure Resource Graph rejected the resource read for these subscriptions.',
  response: 'Azure Resource Graph returned incomplete or unreadable data for these subscriptions.',
  timeout: 'The Azure resource read took too long for these subscriptions. Refresh to try again.',
  limit: 'The inventory exceeded the amount Frogpond can cache. Some resources are missing from the drawer and search.',
}

export class InventoryError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value, max) {
  return typeof value === 'string' && value.length <= max && value.trim() !== '' && !/[\u0000-\u001f\u007f]/u.test(value)
}

function cloudName(row) { return row.cloudName ?? row.environmentName }

function sameCliAccount(row, active) {
  return !active || !record(active.user) || (
    record(row.user) && row.user.type === active.user.type
    && typeof row.user.name === 'string' && typeof active.user.name === 'string'
    && row.user.name.toLowerCase() === active.user.name.toLowerCase()
  )
}

async function cli(args, signal) {
  if (signal.aborted) throw new InventoryError('timeout')
  // Azure CLI for Windows uses az.cmd. All arguments are fixed or checked GUIDs.
  const command = process.platform === 'win32' ? 'cmd.exe' : 'az'
  const argv = [...args, '--only-show-errors', '--output', 'json']
  const commandArgs = process.platform === 'win32' ? ['/d', '/s', '/c', `az ${argv.join(' ')}`] : argv
  let stdout
  try {
    const result = await execute(command, commandArgs, {
      signal, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, AZURE_CORE_COLLECT_TELEMETRY: 'no', AZURE_EXTENSION_USE_DYNAMIC_INSTALL: 'no' },
    })
    stdout = result.stdout
  } catch (error) {
    if (signal.aborted) throw new InventoryError('timeout')
    if (error?.code === 'ENOENT' || error?.code === 9009) throw new InventoryError('cli-missing')
    throw new InventoryError('cli')
  }
  try { return JSON.parse(stdout) }
  catch { throw new InventoryError('cli') }
}

async function listSubscriptions(signal, runCli, tenantId) {
  // --all preserves non-Enabled subscriptions. Only the public Azure cloud is supported.
  const rows = await runCli(['account', 'list', '--all'], signal)
  if (!Array.isArray(rows)) throw new InventoryError('cli')
  if (!rows.length) throw new InventoryError('login')
  // CLI can retain profiles from multiple logins. Keep the current account across its tenants.
  const active = rows.find(row => record(row) && row.isDefault === true)
  if (active && cloudName(active) !== 'AzureCloud') throw new InventoryError('cloud')
  const subscriptions = new Map()
  for (const row of rows) {
    if (!record(row) || !text(row.id, 36) || !GUID.test(row.id) || !text(row.tenantId, 36) || !GUID.test(row.tenantId) || !text(row.name, 512)) continue
    if (cloudName(row) !== 'AzureCloud' || row.name === 'N/A(tenant level account)' || !sameCliAccount(row, active)) continue
    const id = row.id.toLowerCase()
    subscriptions.set(id, { id, tenantId: row.tenantId.toLowerCase(), name: row.name, ...(text(row.state, 64) ? { state: row.state } : {}) })
  }
  if (!subscriptions.size && !rows.some(row => record(row) && cloudName(row) === 'AzureCloud')) throw new InventoryError('cloud')
  const visible = [...subscriptions.values()]
  if (!tenantId) return visible
  const selected = visible.filter(subscription => subscription.tenantId === tenantId)
  if (!selected.length) throw new InventoryError('tenant')
  return selected
}

function byTenant(subscriptions) {
  const tenants = new Map()
  for (const subscription of subscriptions) {
    const scope = tenants.get(subscription.tenantId) ?? []
    scope.push(subscription)
    tenants.set(subscription.tenantId, scope)
  }
  return [...tenants.values()]
}

async function tokenFor(scope, signal, runCli) {
  const subscription = scope.find(item => item.state === 'Enabled') ?? scope[0]
  try {
    const response = await runCli(['account', 'get-access-token', '--subscription', subscription.id, '--resource', `${ARM}/`], signal)
    if (!record(response) || !text(response.accessToken, 32_768) || !/^[\x21-\x7e]+$/u.test(response.accessToken)) throw new InventoryError('token')
    return response.accessToken
  } catch (error) {
    if (error instanceof InventoryError && ['timeout', 'cli-missing'].includes(error.code)) throw error
    throw new InventoryError('token')
  }
}

async function graphPage(subscriptionIds, token, cursor, signal, fetchGraph) {
  let response
  try {
    response = await fetchGraph(GRAPH, {
      method: 'POST', redirect: 'error', signal,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        subscriptions: subscriptionIds,
        query: INVENTORY_QUERY,
        options: { resultFormat: 'objectArray', $top: 1000, ...(cursor ? { $skipToken: cursor } : {}) },
      }),
    })
  } catch {
    throw new InventoryError(signal.aborted ? 'timeout' : 'graph')
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    if (response.status === 401) throw new InventoryError('token')
    if (response.status === 403) throw new InventoryError('denied')
    if (response.status === 429) throw new InventoryError('throttled')
    throw new InventoryError(response.status === 408 || response.status >= 500 ? 'graph' : 'rejected')
  }
  try {
    const chunks = []
    let bytes = 0
    for await (const chunk of response.body) {
      bytes += chunk.length
      if (bytes > MAX_GRAPH_RESPONSE_BYTES) throw new InventoryError('response')
      chunks.push(chunk)
    }
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!record(value) || !Array.isArray(value.data)) throw new InventoryError('response')
    return value
  } catch {
    throw new InventoryError(signal.aborted ? 'timeout' : 'response')
  }
}

function graphResource(row, subscriptions) {
  if (!record(row) || !text(row.id, 4096) || !text(row.name, 1024) || !text(row.type, 512)) return null
  const parts = row.id.split('/')
  if (parts[0] !== '' || parts[1]?.toLowerCase() !== 'subscriptions' || !subscriptions.has(parts[2]?.toLowerCase())) return null
  if (parts.length < 5 || parts.slice(3).some(part => !part || part === '.' || part === '..' || /[?#\\\p{Surrogate}]/u.test(part))) return null
  let cursor = parts[3].toLowerCase() === 'resourcegroups' ? 5 : 3
  while (cursor < parts.length) {
    if (parts[cursor].toLowerCase() !== 'providers' || cursor + 3 >= parts.length) return null
    cursor += 2
    do {
      if (cursor + 1 >= parts.length) return null
      cursor += 2
    } while (cursor < parts.length && parts[cursor].toLowerCase() !== 'providers')
  }
  return { id: row.id, name: row.name, type: row.type, ...(text(row.location, 128) ? { location: row.location } : {}) }
}

function recordIssue(issues, subscriptionIds, code) {
  const message = messages[code] ?? messages.graph
  const retainPrevious = ['throttled', 'graph', 'response', 'timeout'].includes(code)
  const existing = issues.find(issue => issue.message === message && Boolean(issue.retainPrevious) === retainPrevious)
  if (existing) existing.subscriptionIds.push(...subscriptionIds)
  else issues.push({ subscriptionIds, message, ...(retainPrevious ? { retainPrevious: true } : {}) })
}

export async function checkAzure(signal, { tenantId, runCli = cli } = {}) {
  const tenants = byTenant(await listSubscriptions(signal, runCli, tenantId))
  if (!tenants.length) return
  const found = new AbortController()
  const probe = AbortSignal.any([signal, found.signal])
  try {
    for (let offset = 0; offset < tenants.length && !signal.aborted; offset += CONCURRENT_TENANTS) {
      try {
        await Promise.any(tenants.slice(offset, offset + CONCURRENT_TENANTS).map(scope => tokenFor(scope, probe, runCli)))
        return
      } catch { /* Another tenant may still have a working login. */ }
    }
    throw new InventoryError(signal.aborted ? 'timeout' : 'token')
  } finally { found.abort() }
}

export async function loadInventory(signal, { tenantId, runCli = cli, fetchGraph = fetch } = {}) {
  const subscriptions = await listSubscriptions(signal, runCli, tenantId)
  const issues = []
  const resources = new Map()
  let catalogChars = JSON.stringify(subscriptions).length

  const tenants = byTenant(subscriptions)
  async function readTenant(scope) {
    let token
    try { token = await tokenFor(scope, signal, runCli) }
    catch (error) { recordIssue(issues, scope.map(subscription => subscription.id), error?.code); return }

    for (let offset = 0; offset < scope.length; offset += SUBSCRIPTIONS_PER_QUERY) {
      const subscriptionIds = scope.slice(offset, offset + SUBSCRIPTIONS_PER_QUERY).map(subscription => subscription.id)
      const selected = new Set(subscriptionIds)
      const cursors = new Set()
      let cursor
      let malformed = false
      let received = 0
      try {
        do {
          if (signal.aborted) throw new InventoryError('timeout')
          if (catalogChars >= MAX_CATALOG_CHARS) throw new InventoryError('limit')
          const page = await graphPage(subscriptionIds, token, cursor, signal, fetchGraph)
          received += page.data.length
          for (const row of page.data) {
            const resource = graphResource(row, selected)
            if (!resource) { malformed = true; continue }
            const id = resource.id.toLowerCase()
            if (resources.has(id)) continue
            const chars = JSON.stringify(resource).length + 1
            if (catalogChars + chars > MAX_CATALOG_CHARS) {
              catalogChars = MAX_CATALOG_CHARS
              throw new InventoryError('limit')
            }
            catalogChars += chars
            resources.set(id, resource)
          }
          cursor = page.$skipToken
          if (cursor) {
            if (!text(cursor, 32_768) || cursors.has(cursor)) throw new InventoryError('response')
            cursors.add(cursor)
          } else if (page.resultTruncated === true || page.resultTruncated === 'true' || received < page.totalRecords || malformed) throw new InventoryError('response')
        } while (cursor)
      } catch (error) { recordIssue(issues, subscriptionIds, error?.code) }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENT_TENANTS, tenants.length) }, async () => {
    while (tenants.length) await readTenant(tenants.shift())
  }))
  return { version: 1, subscriptions, resources: [...resources.values()], issues }
}
