/** Frogpond's version-1, plain-data boundary. Plugins bundle their own Vue runtime. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
export type Side = 'left' | 'right'
export type WidgetPosition = Side | 'clock'
export type PanelSize = 'regular' | 'wide'
export type WidgetSize = 'compact' | 'regular'
export type ViewKind = 'panel' | 'widget' | 'settings'
export type Dispose = () => void
export interface SetupField {
  key: string
  label: string
  type: 'text' | 'url' | 'secret'
  required?: boolean
  default?: string
}
interface PackageBase {
  id: string
  name: string
  version: string
  apiVersion: 1
  entry: string
  styles?: string[]
}
export interface PluginMetadata extends PackageBase {
  kind: 'plugin'
  /** A host-rendered icon replaces the launcher's visible name. */
  icon?: 'repository' | 'links' | 'pipelines' | 'search' | 'azure'
  views: {
    panel?: { sizes: PanelSize[]; positions: Side[]; presentation?: 'drawer' | 'dialog' }
    widget?: { sizes: WidgetSize[]; positions: WidgetPosition[] }
    settings?: boolean
  }
  requires?: { sourceId: string; capability: string }[]
  /** Use all compatible connections by default, including connections added later. */
  defaultConnections?: 'all'
  /** Offers plain search items to other plugins through the host. */
  searchable?: boolean
}
export interface SourceMetadata extends PackageBase {
  kind: 'data-source'
  capabilities: string[]
  fields: SetupField[]
}
export type PackageMetadata = PluginMetadata | SourceMetadata
export type InstalledPackage = PackageMetadata & { path: string; revision: string }
export type InstalledPlugin = PluginMetadata & { path: string; revision: string }
export type InstalledSource = SourceMetadata & { path: string; revision: string }
export interface Catalog { version: 1; packages: InstalledPackage[] }
export interface PluginPreferences {
  version: 1
  enabled: boolean
  /** Hidden plugins stay disabled and can be restored from Customize. */
  hidden?: boolean
  widget: boolean
  panelSide: Side
  widgetSide: WidgetPosition
  panelSize: PanelSize
  widgetSize: WidgetSize
  connectionIds: string[]
  /** Explicit selection overrides a plugin's all-connections default. */
  connectionMode?: 'all' | 'selected'
  /** Show the enabled panel in the hotbar. Omitted means shown. */
  showInHotbar?: boolean
  /** User ordering before panel plugins without a saved position. */
  hotbarPosition?: number
  /** Page-local shortcut; omitted follows the hotbar digit, empty disables it. */
  hotkey?: string
}
export interface Connection {
  version: 1
  id: string
  sourceId: string
  name: string
  config: Record<string, string>
  connected: boolean
  revision: number
}
/** Deliberately excludes configuration and credentials. */
export interface SafeConnection {
  id: string
  sourceId: string
  name: string
  revision: number
  status: 'connected' | 'disconnected' | 'unavailable'
}
export interface QueryResult {
  connectionId: string
  status: 'fresh' | 'stale' | 'error'
  data?: Json
  fetchedAt?: number
  error?: string
}
export interface QueryOptions {
  signal?: AbortSignal
  refresh?: boolean
  /** Timestamp previously delivered to this consumer, for coalesced manual refresh. */
  seenAt?: number
  onStale?: (result: QueryResult) => void
}
export interface SearchItem {
  id: string
  title: string
  description?: string
  keywords?: string[]
  /** HTTP(S) navigation target; omit to open the provider's panel instead. */
  url?: string
}
export interface SearchProvider { id: string; name: string }
export interface SearchRequest {
  signal: AbortSignal
  refresh?: boolean
  /** Optionally publish complete intermediate snapshots, such as cached items, before returning the final response. */
  onUpdate?: (response: SearchItem[] | SearchResponse) => void
}
export interface SearchResponse { items: SearchItem[]; error?: string }
export interface SearchProviderResult extends SearchResponse { providerId: string }
export interface SearchOptions {
  signal?: AbortSignal
  refresh?: boolean
  /** Receives intermediate snapshots and each provider's final result as soon as it is available. */
  onUpdate?: (result: SearchProviderResult) => void
}
export interface PluginSearch {
  list(): SearchProvider[]
  query(providerIds: string[], options?: SearchOptions): Promise<SearchProviderResult[]>
  subscribe(listener: () => void): Dispose
  open(providerId: string): void
}
export interface PluginContext {
  readonly id: string
  readonly signal: AbortSignal
  storage: {
    read<T extends Json>(fallback: T): T
    write(value: Json): void
    subscribe(listener: () => void): Dispose
  }
  connections: {
    list(): SafeConnection[]
    subscribe(listener: () => void): Dispose
  }
  query(connectionId: string, capability: string, params: Json, options?: QueryOptions): Promise<QueryResult>
  /** Available on hosts that support cross-plugin search. */
  search?: PluginSearch
  openPanel(): void
  reportError(error: unknown): void
}
export interface PanelAction {
  id: string
  label: string
  icon: 'refresh'
  disabled?: boolean
  onClick(): void | Promise<void>
}
export interface ViewContext {
  kind: ViewKind
  signal: AbortSignal
  reportError(error: unknown): void
  /** Replace this panel's host-rendered header actions; unavailable on older hosts and non-panel views. */
  setPanelActions?(actions: PanelAction[]): void
  /** Register how the host should focus this view after revealing it. */
  setFocusHandler?(handler: () => void): void
}
export type MountView = (element: HTMLElement, view: ViewContext) => Dispose | Promise<Dispose>
export interface PluginInstance {
  panel?: MountView
  widget?: MountView
  settings?: MountView
  /** Must match the package's searchable metadata declaration. */
  search?(request: SearchRequest): SearchItem[] | SearchResponse | Promise<SearchItem[] | SearchResponse>
  dispose?: Dispose
}
export interface PluginModule { createPlugin(context: PluginContext): PluginInstance | Promise<PluginInstance> }
export interface SourceRequest {
  config: Record<string, string>
  credentials: Record<string, string>
  signal: AbortSignal
}
export interface SourceInstance {
  connect(request: SourceRequest): Promise<{ credentials?: Record<string, string> } | void>
  query(request: SourceRequest & { connectionId: string; capability: string; params: Json }): Promise<Json>
  disconnect?(request: SourceRequest): Promise<void>
}
export interface SourceModule { createSource(): SourceInstance | Promise<SourceInstance> }
