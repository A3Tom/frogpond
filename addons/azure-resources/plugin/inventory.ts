import type { PluginContext, QueryResult, SafeConnection } from '../../../src/plugins/sdk'
import { AZURE_INVENTORY_CAPABILITY, AZURE_SOURCE_ID, parseInventory, retainIncompleteResources, type AzureCatalog } from '../shared/inventory'

type CachedInventory = { revision: number; inventory: AzureCatalog; fetchedAt?: number }
export type AzureConnectionInventory = { connection: SafeConnection; inventory?: AzureCatalog; fetchedAt?: number; error?: string }
export type AzureInventorySnapshot = { connections: AzureConnectionInventory[] }
export type AzureInventoryOptions = { signal: AbortSignal; refresh?: boolean; onUpdate?: (snapshot: AzureInventorySnapshot) => void }
export type AzureInventory = { load(options: AzureInventoryOptions): Promise<AzureInventorySnapshot> }

function sameConnection(a: SafeConnection, b: SafeConnection): boolean {
  return a.id === b.id && a.revision === b.revision && a.status === b.status
}

function connectionError(connection: SafeConnection): string | undefined {
  if (connection.status === 'disconnected') return 'Reconnect in Customize to view these Azure resources.'
  if (connection.status === 'unavailable') return 'Install the Azure Resource Manager data source to view these Azure resources.'
}

export function createAzureInventory(context: PluginContext): AzureInventory {
  const cached = new Map<string, CachedInventory>()
  const selected = () => context.connections.list().filter(connection => connection.sourceId === AZURE_SOURCE_ID)

  async function load(options: AzureInventoryOptions): Promise<AzureInventorySnapshot> {
    const signal = AbortSignal.any([context.signal, options.signal])
    signal.throwIfAborted()

    const connections = selected()
    for (const [id, snapshot] of cached) {
      if (!connections.some(connection => connection.id === id && connection.revision === snapshot.revision && connection.status === 'connected')) cached.delete(id)
    }
    const errors = new Map(connections.map(connection => [connection.id, connectionError(connection)]))

    function snapshot(): AzureInventorySnapshot {
      const current = selected()
      return { connections: connections.flatMap(connection => {
        const latest = current.find(value => sameConnection(connection, value))
        if (!latest) return []
        const stored = cached.get(connection.id)
        const usable = latest.status === 'connected' && stored?.revision === latest.revision ? stored : undefined
        return [{ connection: latest, inventory: usable?.inventory, fetchedAt: usable?.fetchedAt, error: errors.get(connection.id) }]
      }) }
    }

    function publish() {
      if (signal.aborted || !options.onUpdate) return
      try { options.onUpdate(snapshot()) } catch { /* A delivery does not invalidate the shared data. */ }
    }

    publish()
    await Promise.all(connections.map(async connection => {
      if (connection.status !== 'connected' || signal.aborted) return
      let pending = true
      const accept = (result: QueryResult) => {
        if (!pending || signal.aborted || result.connectionId !== connection.id || result.data === undefined || !selected().some(value => sameConnection(connection, value))) return false
        const stored = cached.get(connection.id)
        const previous = stored?.revision === connection.revision ? stored : undefined
        if (previous?.fetchedAt !== undefined && previous.fetchedAt >= (result.fetchedAt ?? 0)) return false
        const inventory = retainIncompleteResources(parseInventory(result.data), previous?.inventory)
        cached.set(connection.id, { revision: connection.revision, inventory, fetchedAt: result.fetchedAt })
        return true
      }

      try {
        const result = await context.query(connection.id, AZURE_INVENTORY_CAPABILITY, {}, {
          signal, refresh: options.refresh, seenAt: cached.get(connection.id)?.fetchedAt,
          onStale: result => {
            try { if (accept(result)) publish() } catch { /* Preserve a usable snapshot while the source runs. */ }
          },
        })
        signal.throwIfAborted()
        accept(result)
        if (result.status === 'error' || result.error || result.data === undefined) {
          errors.set(connection.id, result.error || 'Azure resources could not be loaded. Try refreshing.')
        }
      } catch (error) {
        signal.throwIfAborted()
        errors.set(connection.id, error instanceof Error ? error.message : 'Azure resources could not be loaded. Try refreshing.')
      } finally { pending = false }
      publish()
    }))
    signal.throwIfAborted()
    return snapshot()
  }

  return { load }
}
