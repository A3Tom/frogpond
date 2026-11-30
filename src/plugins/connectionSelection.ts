import type { PluginMetadata, PluginPreferences, SafeConnection, SourceMetadata } from './sdk'

export function connectionMode(
  plugin: Pick<PluginMetadata, 'defaultConnections'>,
  preferences: Pick<PluginPreferences, 'connectionIds' | 'connectionMode'>,
): 'all' | 'selected' {
  // Preserve existing selections. Older empty setups adopt the package's default
  // without rewriting records; an explicit selected mode can still select none.
  return preferences.connectionMode ?? (preferences.connectionIds.length || plugin.defaultConnections !== 'all' ? 'selected' : 'all')
}

export function compatibleConnections(plugin: PluginMetadata, sources: readonly SourceMetadata[], connections: readonly SafeConnection[]): SafeConnection[] {
  return connections.filter(connection => {
    const requirements = plugin.requires?.filter(requirement => requirement.sourceId === connection.sourceId) ?? []
    const source = sources.find(candidate => candidate.id === connection.sourceId)
    return requirements.length > 0 && requirements.every(requirement => source?.capabilities.includes(requirement.capability))
  })
}

export function selectedConnections(plugin: PluginMetadata, preferences: PluginPreferences, sources: readonly SourceMetadata[], connections: readonly SafeConnection[]): SafeConnection[] {
  if (connectionMode(plugin, preferences) === 'all') return compatibleConnections(plugin, sources, connections)
  return connections.filter(connection => preferences.connectionIds.includes(connection.id) && plugin.requires?.some(requirement => requirement.sourceId === connection.sourceId))
}
