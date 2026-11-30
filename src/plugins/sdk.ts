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
  icon?: 'repository' | 'links' | 'pipelines'
  views: {
    panel?: { sizes: PanelSize[]; positions: Side[]; presentation?: 'drawer' }
    widget?: { sizes: WidgetSize[]; positions: WidgetPosition[] }
    settings?: boolean
  }
  requires?: { sourceId: string; capability: string }[]
  /** Use all compatible connections by default, including connections added later. */
  defaultConnections?: 'all'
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
}
export type MountView = (element: HTMLElement, view: ViewContext) => Dispose | Promise<Dispose>
export interface PluginInstance {
  panel?: MountView
  widget?: MountView
  settings?: MountView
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
