import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConnectionBroker } from '../src/plugins/connections'
import { PREFIX, readRecord, recordKeys, writeRecord } from '../src/plugins/records'
import type { InstalledSource, SourceInstance } from '../src/plugins/sdk'

/** A serial lock queue, with browser-style cancellation only before acquisition. */
class TestLocks {
  private tails = new Map<string, Promise<void>>()
  request<T>(name: string, options: LockOptions, callback: () => T | Promise<T>): Promise<T> {
    const previous = this.tails.get(name) ?? Promise.resolve()
    let release!: () => void
    this.tails.set(name, new Promise<void>(resolve => { release = resolve }))
    return new Promise<T>((resolve, reject) => {
      let started = false
      const abort = () => { if (!started) reject(new DOMException('Aborted', 'AbortError')) }
      options.signal?.addEventListener('abort', abort, { once: true })
      if (options.signal?.aborted) abort()
      void previous.then(async () => {
        options.signal?.removeEventListener('abort', abort)
        if (options.signal?.aborted) { release(); return }
        started = true
        try { resolve(await callback()) } catch (error) { reject(error) } finally { release() }
      })
    })
  }
}

const source: InstalledSource = {
  id: 'demo.source', kind: 'data-source', name: 'Demo', version: '1', apiVersion: 1, entry: 'index.js', path: 'addons/demo.source/', revision: 'first-build', capabilities: ['items'],
  fields: [{ key: 'team', label: 'Team', type: 'text', required: true }, { key: 'token', label: 'Token', type: 'secret' }],
}
const brokers: ConnectionBroker[] = []
function broker(adapter: SourceInstance, sources = () => [source]) {
  const instance = new ConnectionBroker(sources, async () => adapter)
  brokers.push(instance)
  return instance
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }
async function flush() { for (let i = 0; i < 30; i++) await Promise.resolve() }

beforeEach(() => { localStorage.clear(); vi.stubGlobal('navigator', { locks: new TestLocks() }) })
afterEach(() => { for (const instance of brokers.splice(0)) instance.dispose(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('shared connections', () => {
  it('shares canonical queries across hosts, isolates connections and package revisions, and keeps secrets out of metadata', async () => {
    const query = vi.fn<SourceInstance['query']>(async request => ({ team: request.config.team!, params: request.params }))
    const adapter: SourceInstance = { connect: async () => {}, query }
    let installed = source
    const first = broker(adapter, () => [installed])
    const second = broker(adapter, () => [installed])
    const engineering = await first.create(source.id, 'Engineering', { team: 'Engineering', token: 'private-token' })
    const platform = await first.create(source.id, 'Platform', { team: 'Platform' })
    const results = await Promise.all([
      first.query(engineering, 'items', { a: 1, b: 2 }),
      second.query(engineering, 'items', { b: 2, a: 1 }),
      second.query(platform, 'items', { a: 1, b: 2 }),
    ])
    expect(query).toHaveBeenCalledTimes(2)
    expect(results.map(result => result.status)).toEqual(['fresh', 'fresh', 'fresh'])
    expect(query.mock.calls[0]![0].credentials).toEqual({ token: 'private-token' })
    expect(JSON.stringify(first.safeList())).not.toContain('private-token')
    expect(first.get(engineering)?.config).toEqual({ team: 'Engineering' })
    const oldRevision = first.get(engineering)!.revision
    await first.rename(engineering, 'Renamed')
    expect(first.get(engineering)!.revision).toBe(oldRevision)
    await first.query(engineering, 'items', { a: 1, b: 2 })
    expect(query).toHaveBeenCalledTimes(2)
    installed = { ...source, revision: 'replacement-build' }
    await first.query(engineering, 'items', { a: 1, b: 2 })
    expect(query).toHaveBeenCalledTimes(3)
  })

  it('detaches a closing view without cancelling the shared read or another consumer', async () => {
    const response = deferred<{ count: number }>()
    const query = vi.fn<SourceInstance['query']>(() => response.promise)
    const adapter: SourceInstance = { connect: async () => {}, query }
    const first = broker(adapter)
    const second = broker(adapter)
    const id = await first.create(source.id, 'Engineering', { team: 'Engineering' })
    const closing = new AbortController()
    const original = first.query(id, 'items', {}, { signal: closing.signal })
    const cancelled = expect(original).rejects.toMatchObject({ name: 'AbortError' })
    await flush()
    expect(query).toHaveBeenCalledTimes(1)
    const waiting = second.query(id, 'items', {})
    closing.abort()
    await cancelled
    expect(query.mock.calls[0]![0].signal.aborted).toBe(false)
    response.resolve({ count: 1 })
    expect(await waiting).toMatchObject({ status: 'fresh', data: { count: 1 } })
    expect(query).toHaveBeenCalledTimes(1)
    await first.query(id, 'items', {})
    expect(query).toHaveBeenCalledTimes(1)
  })

  it('discards old responses and credentials after disconnect, including late connection setup', async () => {
    const response = deferred<{ private: string }>()
    const setup = deferred<void>()
    let delaySetup = false
    const adapter: SourceInstance = { connect: () => delaySetup ? setup.promise : Promise.resolve(), query: () => response.promise }
    const first = broker(adapter)
    const second = broker(adapter)
    const id = await first.create(source.id, 'Engineering', { team: 'Engineering', token: 'secret' })
    const reading = first.query(id, 'items', {})
    await flush()
    await second.disconnect(id)
    response.resolve({ private: 'old data' })
    expect(await reading).toMatchObject({ status: 'error' })
    expect(recordKeys(`cache.${id}.`)).toEqual([])
    expect(localStorage.getItem(PREFIX + `credentials.${id}`)).toBeNull()
    delaySetup = true
    const reconnecting = first.update(id, 'Engineering', { team: 'Engineering', token: 'new-secret' })
    const rejected = expect(reconnecting).rejects.toThrow()
    await flush()
    await second.disconnect(id)
    setup.resolve()
    await rejected
    expect(first.get(id)?.connected).toBe(false)
    expect(localStorage.getItem(PREFIX + `credentials.${id}`)).toBeNull()
  })

  it('retains stale successes on failure, shares manual refresh, and bounds uncooperative sources', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-26T12:00:00Z'))
    const query = vi.fn<SourceInstance['query']>(async () => ({ count: 1 }))
    const first = broker({ connect: async () => {}, query })
    const id = await first.create(source.id, 'Engineering', { team: 'Engineering' })
    const initial = await first.query(id, 'items', {})
    await Promise.all([
      first.query(id, 'items', {}, { refresh: true, seenAt: initial.fetchedAt }),
      first.query(id, 'items', {}, { refresh: true, seenAt: initial.fetchedAt }),
    ])
    expect(query).toHaveBeenCalledTimes(2)
    vi.setSystemTime(Date.now() + 61_000)
    query.mockImplementation(() => new Promise(() => {}))
    const stale = vi.fn()
    const timedOut = first.query(id, 'items', {}, { onStale: stale })
    await flush()
    await vi.advanceTimersByTimeAsync(10_001)
    expect(stale).toHaveBeenCalledWith(expect.objectContaining({ status: 'stale', data: { count: 1 } }))
    expect(await timedOut).toMatchObject({ status: 'stale', data: { count: 1 }, error: expect.stringContaining('10 seconds') })
  })

  it('deletes saved credentials, cache and compatible plugin bindings without an installed source', async () => {
    let installed = [source]
    const first = broker({ connect: async () => {}, query: async () => ({ private: 'saved result' }) }, () => installed)
    const id = await first.create(source.id, 'Engineering', { team: 'Engineering', token: 'secret' })
    const other = await first.create(source.id, 'Platform', { team: 'Platform', token: 'other-secret' })
    await first.query(id, 'items', {})
    await first.query(other, 'items', {})
    const preferences = { version: 1, enabled: true, widget: true, panelSide: 'right', widgetSide: 'left', panelSize: 'wide', widgetSize: 'compact', connectionIds: [id, other], futureOption: 'keep' }
    writeRecord('preferences.demo.items', preferences)
    writeRecord('preferences.unknown', { version: 2, connectionIds: [id], futureData: 'keep' })
    writeRecord('plugin.demo.items', { filter: 'keep' })
    const unknownBefore = localStorage.getItem(PREFIX + 'preferences.unknown')
    installed = []
    await first.remove(id)
    expect(first.get(id)).toBeNull()
    expect(localStorage.getItem(PREFIX + `credentials.${id}`)).toBeNull()
    expect(recordKeys(`cache.${id}.`)).toEqual([])
    expect(readRecord('preferences.demo.items')).toEqual({ ...preferences, connectionMode: 'selected', connectionIds: [other] })
    expect(localStorage.getItem(PREFIX + 'preferences.unknown')).toBe(unknownBefore)
    expect(readRecord('plugin.demo.items')).toEqual({ filter: 'keep' })
    expect(first.get(other)?.connected).toBe(true)
    expect(readRecord(`credentials.${other}`)).toEqual({ token: 'other-secret' })
    expect(recordKeys(`cache.${other}.`)).toHaveLength(1)
  })

  it('cancels old reads and setup after deletion without recreating saved records', async () => {
    const response = deferred<{ private: string }>()
    const setup = deferred<void>()
    let delaySetup = false
    const adapter: SourceInstance = { connect: () => delaySetup ? setup.promise : Promise.resolve(), query: () => response.promise }
    const first = broker(adapter)
    const second = broker(adapter)
    const id = await first.create(source.id, 'Engineering', { team: 'Engineering', token: 'secret' })
    const reading = first.query(id, 'items', {})
    await flush()
    await second.remove(id)
    response.resolve({ private: 'old data' })
    expect(await reading).toMatchObject({ status: 'error' })
    expect(recordKeys(`cache.${id}.`)).toEqual([])
    const pendingId = await first.create(source.id, 'Platform', { team: 'Platform' })
    delaySetup = true
    const reconnecting = first.update(pendingId, 'Platform', { team: 'Platform', token: 'new-secret' })
    const rejected = expect(reconnecting).rejects.toThrow()
    await flush()
    await second.remove(pendingId)
    setup.resolve()
    await rejected
    expect(first.get(pendingId)).toBeNull()
    expect(localStorage.getItem(PREFIX + `credentials.${pendingId}`)).toBeNull()
  })

  it('rejects edits already queued behind a deletion instead of recreating the connection', async () => {
    const first = broker({ connect: async () => {}, query: async () => null })
    const id = await first.create(source.id, 'Engineering', { team: 'Engineering' })
    const deleting = first.remove(id)
    // The edit observes the old record before the asynchronous deletion acquires its lock.
    const updating = first.update(id, 'Engineering', { team: 'Changed', token: 'secret' })
    const rejected = expect(updating).rejects.toThrow('no longer exists')
    await deleting
    await rejected
    expect(first.get(id)).toBeNull()
    expect(localStorage.getItem(PREFIX + `credentials.${id}`)).toBeNull()
  })
})
