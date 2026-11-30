import { canonicalJson, PREFIX, readRecord, recordKeys, removeRecord, storageAvailable, subscribeRecords, writeRecord } from './records'
import type { Connection, Dispose, InstalledSource, Json, QueryOptions, QueryResult, SafeConnection, SourceInstance } from './sdk'

const FRESH_FOR = 60_000
const REQUEST_TIMEOUT = 10_000
interface CachedQuery { connectionId: string; revision: number; sourceRevision: string; data?: Json; fetchedAt?: number; attemptedAt: number; error?: string }
interface ActiveRead { revision: number; controller: AbortController }

function abortError() { return new DOMException('This view has closed.', 'AbortError') }
function message(error: unknown, credentials: Record<string, string> = {}) {
  let text = error instanceof Error ? error.message : String(error)
  for (const secret of Object.values(credentials)) if (secret) text = text.split(secret).join('[redacted]')
  return text || 'The data source could not complete this request.'
}
function isJson(value: unknown, seen = new Set<object>()): value is Json {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object' || seen.has(value)) return false
  seen.add(value)
  const valid = Array.isArray(value) ? value.every(item => isJson(item, seen)) : Object.getPrototypeOf(value) === Object.prototype && Object.values(value).every(item => isJson(item, seen))
  seen.delete(value)
  return valid
}
function credentialsRecord(id: string): Record<string, string> {
  const value = readRecord<Record<string, string>>(`credentials.${id}`) ?? {}
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.values(value).some(item => typeof item !== 'string')) throw new Error('Saved connection credentials are incompatible; they have been retained.')
  return value
}
function connectionRecord(id: string): Connection | null {
  const value = readRecord<Connection>(`connection.${id}`)
  if (value === null) return null
  if (value.version !== 1 || value.id !== id || typeof value.sourceId !== 'string' || typeof value.name !== 'string' || typeof value.connected !== 'boolean' || !Number.isInteger(value.revision) || value.revision < 1 || !value.config || typeof value.config !== 'object' || Array.isArray(value.config) || Object.values(value.config).some(item => typeof item !== 'string')) throw new Error(`Saved connection ${id} is incompatible; it has been retained.`)
  return value
}
function cachedRecord(key: string): CachedQuery | null {
  const value = readRecord<CachedQuery>(key)
  if (value === null) return null
  if (typeof value.connectionId !== 'string' || typeof value.sourceRevision !== 'string' || !Number.isInteger(value.revision) || !Number.isFinite(value.attemptedAt) || (value.fetchedAt !== undefined && !Number.isFinite(value.fetchedAt)) || (value.data !== undefined && !isJson(value.data)) || (value.error !== undefined && typeof value.error !== 'string')) throw new Error('Saved query cache is incompatible; it has been retained.')
  return value
}
function deliver<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work
  if (signal.aborted) { void work.catch(() => {}); return Promise.reject(abortError()) }
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(abortError())
    signal.addEventListener('abort', abort, { once: true })
    work.then(value => { if (!signal.aborted) resolve(value) }, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

/** Same-origin Web Locks coordinate cache reads across independently opened new tabs. */
export class ConnectionBroker {
  private readonly active = new Map<string, Set<ActiveRead>>()
  private readonly stopRecords: Dispose

  constructor(private readonly sources: () => InstalledSource[], private readonly loadSource: (source: InstalledSource) => Promise<SourceInstance>) {
    this.stopRecords = subscribeRecords(key => {
      if (key !== null && !key.startsWith(PREFIX + 'connection.')) return
      for (const [id, reads] of this.active) {
        let current: Connection | null = null
        try { current = this.get(id) } catch { /* An incompatible record also invalidates old work. */ }
        for (const read of reads) if (!current || current.revision !== read.revision) read.controller.abort(new DOMException('The connection changed.', 'AbortError'))
      }
    })
  }

  dispose() {
    this.stopRecords()
    for (const reads of this.active.values()) for (const read of reads) read.controller.abort()
    this.active.clear()
  }

  private support() {
    if (!storageAvailable()) throw new Error('Connections need browser-local storage, which is unavailable.')
    if (!navigator.locks) throw new Error('Connections need Web Locks to share requests between tabs. Use a supported browser in a secure context.')
  }
  private async lock<T>(key: string, task: () => Promise<T> | T, signal?: AbortSignal): Promise<T> {
    this.support()
    return await navigator.locks.request(`frogpond.addons.${key}`, { mode: 'exclusive', ...(signal ? { signal } : {}) }, () => task())
  }
  private source(id: string) {
    const source = this.sources().find(value => value.id === id)
    if (!source) throw new Error(`The data source ${id} is not installed.`)
    return source
  }
  get(id: string): Connection | null { return connectionRecord(id) }
  list(): Connection[] { return recordKeys('connection.').map(key => connectionRecord(key.slice('connection.'.length))).filter((value): value is Connection => value !== null) }
  safeList(): SafeConnection[] {
    return this.list().map(({ id, sourceId, name, revision, connected }) => ({ id, sourceId, name, revision, status: !this.sources().some(source => source.id === sourceId) ? 'unavailable' : connected ? 'connected' : 'disconnected' }))
  }
  subscribe(listener: () => void): Dispose {
    return subscribeRecords(key => { if (key === null || key.startsWith(PREFIX + 'connection.')) listener() })
  }
  private name(value: string) { const name = value.trim(); if (!name) throw new Error('Give this connection a name.'); return name.slice(0, 80) }
  private splitFields(source: InstalledSource, fields: Record<string, string>, previousCredentials: Record<string, string>) {
    const config: Record<string, string> = {}
    const credentials = { ...previousCredentials }
    for (const field of source.fields) {
      const supplied = fields[field.key] ?? field.default ?? ''
      const value = field.type === 'secret' ? supplied || credentials[field.key] || '' : supplied.trim()
      if (field.required && !value) throw new Error(`${field.label} is required.`)
      if (field.type === 'url' && value) {
        let url: URL
        try { url = new URL(value) } catch { throw new Error(`${field.label} must be a complete HTTP(S) URL.`) }
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error(`${field.label} must be a complete HTTP(S) URL.`)
      }
      if (field.type === 'secret') { if (value) credentials[field.key] = value }
      else config[field.key] = value
    }
    return { config, credentials }
  }
  private clearCache(id: string) { for (const key of recordKeys(`cache.${id}.`)) removeRecord(key) }
  private removeBindings(id: string) {
    for (const key of recordKeys('preferences.')) {
      let saved: unknown
      try { saved = readRecord<unknown>(key) } catch { continue /* Retain unreadable or newer records. */ }
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) continue
      const preferences = saved as Record<string, unknown>
      if (preferences.version !== 1 || typeof preferences.enabled !== 'boolean' || typeof preferences.widget !== 'boolean' || (preferences.connectionMode !== undefined && preferences.connectionMode !== 'all' && preferences.connectionMode !== 'selected') || !Array.isArray(preferences.connectionIds) || preferences.connectionIds.some(value => typeof value !== 'string')) continue
      if (preferences.connectionIds.includes(id)) writeRecord(key, { ...preferences, connectionMode: preferences.connectionMode ?? 'selected', connectionIds: preferences.connectionIds.filter(value => value !== id) })
    }
  }
  private async bounded<T>(id: string, revision: number, task: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const read = { revision, controller: new AbortController() }
    const reads = this.active.get(id) ?? new Set<ActiveRead>()
    this.active.set(id, reads)
    reads.add(read)
    let timer: ReturnType<typeof setTimeout> | undefined
    let onAbort: (() => void) | undefined
    try {
      if (this.get(id)?.revision !== revision) throw new Error('The connection changed before this request could start.')
      const interrupted = new Promise<never>((_, reject) => {
        onAbort = () => reject(read.controller.signal.reason ?? new DOMException('The connection changed.', 'AbortError'))
        read.controller.signal.addEventListener('abort', onAbort, { once: true })
        timer = setTimeout(() => read.controller.abort(new Error('The data source timed out after 10 seconds.')), REQUEST_TIMEOUT)
      })
      return await Promise.race([Promise.resolve().then(() => task(read.controller.signal)), interrupted])
    } finally {
      clearTimeout(timer)
      if (onAbort) read.controller.signal.removeEventListener('abort', onAbort)
      reads.delete(read)
      if (!reads.size) this.active.delete(id)
    }
  }
  async create(sourceId: string, name: string, fields: Record<string, string>): Promise<string> {
    this.support()
    const id = crypto.randomUUID()
    await this.configure(id, sourceId, name, fields)
    return id
  }
  async update(id: string, name: string, fields: Record<string, string>): Promise<void> {
    const current = this.get(id)
    if (!current) throw new Error('This connection no longer exists.')
    await this.configure(id, current.sourceId, name, fields, true)
  }
  private async configure(id: string, sourceId: string, name: string, fields: Record<string, string>, requireExisting = false) {
    const source = this.source(sourceId)
    const label = this.name(name)
    const prepared = await this.lock(`connection.${id}`, () => {
      const previous = this.get(id)
      if (requireExisting && !previous) throw new Error('This connection no longer exists.')
      const { config, credentials } = this.splitFields(source, fields, credentialsRecord(id))
      const connection: Connection = { version: 1, id, sourceId, name: label, config, connected: false, revision: (previous?.revision ?? 0) + 1 }
      // Disabling the previous revision is synchronous with invalidating its private cache.
      writeRecord(`connection.${id}`, connection)
      writeRecord(`credentials.${id}`, credentials)
      this.clearCache(id)
      return { connection, credentials }
    })
    try {
      const result = await this.bounded(id, prepared.connection.revision, async signal => {
        const adapter = await this.loadSource(source)
        signal.throwIfAborted()
        return adapter.connect({ config: prepared.connection.config, credentials: prepared.credentials, signal })
      })
      await this.lock(`connection.${id}`, () => {
        const current = this.get(id)
        if (!current || current.revision !== prepared.connection.revision) throw new Error('The connection changed while connecting. Its newer settings were kept.')
        const credentials = result?.credentials ?? prepared.credentials
        if (!credentials || typeof credentials !== 'object' || Array.isArray(credentials) || Object.values(credentials).some(value => typeof value !== 'string')) throw new Error('The source returned invalid credentials.')
        writeRecord(`credentials.${id}`, credentials)
        writeRecord(`connection.${id}`, { ...current, connected: true })
      })
    } catch (error) { throw new Error(message(error, prepared.credentials)) }
  }
  async rename(id: string, name: string): Promise<void> {
    const label = this.name(name)
    await this.lock(`connection.${id}`, () => {
      const current = this.get(id)
      if (!current) throw new Error('This connection no longer exists.')
      writeRecord(`connection.${id}`, { ...current, name: label })
    })
  }
  async reconnect(id: string): Promise<void> {
    const current = this.get(id)
    if (!current) throw new Error('This connection no longer exists.')
    await this.configure(id, current.sourceId, current.name, current.config, true)
  }
  async disconnect(id: string): Promise<void> {
    const previous = await this.lock(`connection.${id}`, () => {
      const current = this.get(id)
      if (!current) throw new Error('This connection no longer exists.')
      const credentials = credentialsRecord(id)
      writeRecord(`connection.${id}`, { ...current, connected: false, revision: current.revision + 1 })
      removeRecord(`credentials.${id}`)
      this.clearCache(id)
      return { current, credentials }
    })
    const source = this.sources().find(value => value.id === previous.current.sourceId)
    if (source && previous.current.connected) {
      await this.bounded(id, previous.current.revision + 1, async signal => {
        const adapter = await this.loadSource(source)
        signal.throwIfAborted()
        if (adapter.disconnect) await adapter.disconnect({ config: previous.current.config, credentials: previous.credentials, signal })
      }).catch(() => { /* Local disconnect has already completed; the optional remote hook cannot reverse it. */ })
    }
  }
  /** Delete this browser's saved connection, even when its source is unavailable. */
  async remove(id: string): Promise<void> {
    await this.lock(`connection.${id}`, () => {
      // Removing the record first invalidates in-flight reads and setup in every tab.
      // Deletion is local; no installed or working provider is required.
      removeRecord(`connection.${id}`)
      removeRecord(`credentials.${id}`)
      this.clearCache(id)
      this.removeBindings(id)
    })
  }
  private result(id: string, cached: CachedQuery): QueryResult {
    return { connectionId: id, status: cached.error ? cached.data === undefined ? 'error' : 'stale' : Date.now() - (cached.fetchedAt ?? 0) < FRESH_FOR ? 'fresh' : 'stale', ...(cached.data !== undefined ? { data: cached.data, fetchedAt: cached.fetchedAt } : {}), ...(cached.error ? { error: cached.error } : {}) }
  }
  async query(id: string, capability: string, params: Json, options: QueryOptions = {}): Promise<QueryResult> {
    if (options.signal?.aborted) throw abortError()
    try {
      this.support()
      if (!isJson(params)) throw new Error('Query parameters must be JSON-compatible.')
      const connection = this.get(id)
      if (!connection?.connected) throw new Error('This connection is disconnected.')
      const source = this.source(connection.sourceId)
      if (!source.capabilities.includes(capability)) throw new Error(`This source does not provide ${capability}.`)
      const key = `cache.${id}.${connection.revision}.${source.revision}.${encodeURIComponent(capability)}.${encodeURIComponent(canonicalJson(params))}`
      const initial = cachedRecord(key)
      const initialAttempt = initial?.attemptedAt ?? 0
      const alreadySeen = options.seenAt ?? initial?.fetchedAt ?? 0
      if (initial?.data !== undefined && !initial.error && Date.now() - (initial.fetchedAt ?? 0) < FRESH_FOR && !options.refresh) return this.result(id, initial)
      if (initial?.data !== undefined) options.onStale?.({ ...this.result(id, initial), status: 'stale' })
      const shared = this.lock(`query.${key}`, async () => {
        const current = this.get(id)
        if (!current?.connected || current.revision !== connection.revision) throw new Error('The connection changed. Reopen this view to use its current settings.')
        const cached = cachedRecord(key)
        if (cached) {
          const fresh = cached.data !== undefined && !cached.error && Date.now() - (cached.fetchedAt ?? 0) < FRESH_FOR
          if (fresh && (!options.refresh || (cached.fetchedAt ?? 0) > alreadySeen)) return this.result(id, cached)
          // Concurrent consumers also share a failed attempt, without turning it into a long-lived failure cache.
          if (cached.error && cached.attemptedAt > initialAttempt) return this.result(id, cached)
        }
        const credentials = credentialsRecord(id)
        let next: CachedQuery
        const attemptedAt = Math.max(Date.now(), (cached?.attemptedAt ?? 0) + 1)
        try {
          const data = await this.bounded(id, connection.revision, async signal => {
            const adapter = await this.loadSource(source)
            signal.throwIfAborted()
            return adapter.query({ config: connection.config, credentials, signal, connectionId: id, capability, params })
          })
          if (!isJson(data)) throw new Error('The data source returned a non-JSON result.')
          next = { connectionId: id, revision: connection.revision, sourceRevision: source.revision, data, fetchedAt: Math.max(Date.now(), (cached?.fetchedAt ?? 0) + 1), attemptedAt }
        } catch (error) {
          next = { connectionId: id, revision: connection.revision, sourceRevision: source.revision, ...(cached?.data !== undefined ? { data: cached.data, fetchedAt: cached.fetchedAt } : {}), attemptedAt, error: message(error, credentials) }
        }
        return this.lock(`connection.${id}`, () => {
          const latest = this.get(id)
          if (!latest?.connected || latest.revision !== connection.revision) throw new Error('The connection changed. Its previous result was discarded.')
          writeRecord(key, next)
          return this.result(id, next)
        })
      }, options.signal)
      return await deliver(shared, options.signal)
    } catch (error) {
      if (options.signal?.aborted) throw abortError()
      return { connectionId: id, status: 'error', error: message(error) }
    }
  }
}
