import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSource as githubSource } from '../github-source'
import { createSource as localSource, NATIVE_HOST } from '../local-source'
import { isRepositoryActivity, parseRepositoryActivity } from '../shared/activity'
import type { RepositoryActivity } from '../shared/activity'

afterEach(() => vi.unstubAllGlobals())

const timestamp = '2026-11-27T12:00:00.000Z'
const activity: RepositoryActivity = {
  version: 1, kind: 'local', scannedAt: timestamp, notices: [],
  repositories: [{ id: '/repositories/project', name: 'project', fullName: 'me/project', remoteUrl: 'https://github.com/me/project', localPath: '/repositories/project', lastActivityAt: timestamp, lastCommitAt: null, branch: 'feature', dirty: true }],
}

function commit(id: number, fullName: string, date: string) {
  return { repository: { id, full_name: fullName, name: fullName.split('/')[1], pushed_at: '2099-01-01T00:00:00Z' }, commit: { author: { date } } }
}

function json(value: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } })
}

describe('GitHub repository source', () => {
  it('uses the requesting account’s authored commits, groups repositories, and sorts by authored date', async () => {
    const fetch = vi.fn(async (input: string, init?: RequestInit) => {
      const token = new Headers(init?.headers).get('Authorization')
      if (input.endsWith('/user')) return json({ login: token === 'Bearer alpha' ? 'first-user' : 'second-user' })
      const query = new URL(input).searchParams
      expect(query.get('sort')).toBe('author-date')
      expect(query.get('order')).toBe('desc')
      expect(query.get('q')).toBe(`author:${token === 'Bearer alpha' ? 'first-user' : 'second-user'}`)
      return json({ total_count: 3, incomplete_results: false, items: [
        commit(1, 'team/older', '2026-11-20T14:00:00Z'),
        commit(2, 'team/newer', '2026-11-26T14:00:00Z'),
        commit(1, 'team/older', '2026-11-25T14:00:00Z'),
      ] })
    })
    vi.stubGlobal('fetch', fetch)
    const source = githubSource()
    const results = await Promise.all(['alpha', 'beta'].map(token => source.query({ config: {}, credentials: { token }, signal: new AbortController().signal, connectionId: token, capability: 'repository-activity', params: {} })))
    for (const value of results) {
      const result = parseRepositoryActivity(value)
      expect(result.repositories.map(repository => repository.fullName)).toEqual(['team/newer', 'team/older'])
      expect(result.repositories[1]!.lastActivityAt).toBe('2026-11-25T14:00:00.000Z')
      expect(JSON.stringify(result)).not.toContain('2099')
      expect(JSON.stringify(result)).not.toContain('alpha')
      expect(result.notices[0]).toContain('default branches')
    }
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it('retains received data and an explicit partial-result notice if a later search page fails', async () => {
    const items = Array.from({ length: 100 }, () => commit(1, 'me/repository', timestamp))
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ login: 'me' }))
      .mockResolvedValueOnce(json({ total_count: 150, incomplete_results: true, items }))
      .mockResolvedValueOnce(json({}, 503)))
    const result = parseRepositoryActivity(await githubSource().query({ config: {}, credentials: { token: 'secret' }, signal: new AbortController().signal, connectionId: 'one', capability: 'repository-activity', params: {} }))
    expect(result.repositories).toHaveLength(1)
    expect(result.notices.some(notice => notice.includes('incomplete'))).toBe(true)
    expect(result.notices.some(notice => notice.includes('could not finish'))).toBe(true)
    expect(result.notices.some(notice => notice.includes('100 of 150'))).toBe(true)
  })

  it('rejects malformed commits rather than trusting TypeScript assertions', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ login: 'me' }))
      .mockResolvedValueOnce(json({ total_count: 1, incomplete_results: false, items: [commit(1, 'me/repository', 'not-a-date')] })))
    await expect(githubSource().query({ config: {}, credentials: { token: 'secret' }, signal: new AbortController().signal, connectionId: 'one', capability: 'repository-activity', params: {} })).rejects.toThrow('unsupported repository')
  })

  it('sanitizes API and network failures and honors cancellation', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('failed with Authorization secret-token')))
    const request = { config: {}, credentials: { token: 'secret-token' }, signal: new AbortController().signal }
    await expect(githubSource().connect(request)).rejects.toThrow('could not be reached')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ message: 'secret-token' }, 403, { 'x-ratelimit-remaining': '0' })))
    await expect(githubSource().connect(request)).rejects.toThrow('request limit')
    const controller = new AbortController()
    controller.abort(new DOMException('Cancelled', 'AbortError'))
    await expect(githubSource().connect({ ...request, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })
})

function nativePort() {
  const messages = new Set<(message: unknown) => void>()
  const disconnects = new Set<() => void>()
  return {
    onMessage: { addListener: (listener: (value: unknown) => void) => messages.add(listener), removeListener: (listener: (value: unknown) => void) => messages.delete(listener) },
    onDisconnect: { addListener: (listener: () => void) => disconnects.add(listener), removeListener: (listener: () => void) => disconnects.delete(listener) },
    postMessage: vi.fn(), disconnect: vi.fn(),
    emit: (value: unknown) => [...messages].forEach(listener => listener(value)),
    emitDisconnect: () => [...disconnects].forEach(listener => listener()),
    listenerCount: () => messages.size + disconnects.size,
  }
}

describe('local repository source', () => {
  it.each(['C:\\Users\\Me\\My repositories', 'D:/Projects', '\\\\server\\Repositories'])('passes the Windows repositories root %s unchanged to the helper', async root => {
    const port = nativePort()
    vi.stubGlobal('chrome', { runtime: { connectNative: () => port } })
    const pending = localSource().connect({ config: { root }, credentials: {}, signal: new AbortController().signal })
    expect(port.postMessage).toHaveBeenCalledWith({ version: 1, action: 'scan', root })
    const windowsActivity = { ...activity, repositories: [{ ...activity.repositories[0], id: `${root}\\project`, localPath: `${root}\\project`, fullName: 'personal\\project' }] }
    port.emit(windowsActivity)
    await expect(pending).resolves.toBeUndefined()
    expect(port.disconnect).toHaveBeenCalledOnce()
    expect(port.listenerCount()).toBe(0)
  })

  it.each(['C:repositories', '\\repositories'])('rejects a Windows path without an absolute drive or share: %s', async root => {
    await expect(localSource().connect({ config: { root }, credentials: {}, signal: new AbortController().signal })).rejects.toThrow('absolute path')
  })

  it.each([
    ['Specified native messaging host not found.', 'not registered where this browser looks'],
    ['Access to the specified native messaging host is forbidden.', 'extension ID is not allowed'],
    ['Failed to start native messaging host.', 'could not start'],
    ['Native host has exited.', 'exited before replying'],
    ['Error when communicating with the native messaging host.', 'could not read the local helper response'],
    ['Unexpected process failure: private-details', 'local helper is unavailable'],
  ])('explains native failure %s without forwarding process details', async (message, explanation) => {
    const port = nativePort()
    vi.stubGlobal('chrome', { runtime: { connectNative: () => port, lastError: { message } } })
    const pending = localSource().connect({ config: { root: '/repositories' }, credentials: {}, signal: new AbortController().signal })
    port.emitDisconnect()
    await expect(pending).rejects.toThrow(explanation)
    await expect(pending).rejects.not.toThrow('private-details')
    expect(port.listenerCount()).toBe(0)
    expect(port.disconnect).toHaveBeenCalledOnce()
  })

  it('requests an on-demand native scan and disposes its port and subscriptions', async () => {
    const port = nativePort()
    const connectNative = vi.fn(() => port)
    vi.stubGlobal('chrome', { runtime: { connectNative } })
    const pending = localSource().query({ config: { root: '/repositories' }, credentials: {}, signal: new AbortController().signal, connectionId: 'local', capability: 'repository-activity', params: {} })
    expect(connectNative).toHaveBeenCalledWith(NATIVE_HOST)
    expect(port.postMessage).toHaveBeenCalledWith({ version: 1, action: 'scan', root: '/repositories' })
    port.emit(activity)
    await expect(pending).resolves.toEqual(activity)
    expect(port.disconnect).toHaveBeenCalledOnce()
    expect(port.listenerCount()).toBe(0)
  })

  it('disconnects on abort and ignores late native deliveries', async () => {
    const port = nativePort()
    vi.stubGlobal('chrome', { runtime: { connectNative: () => port } })
    const controller = new AbortController()
    const pending = localSource().query({ config: { root: '/repositories' }, credentials: {}, signal: controller.signal, connectionId: 'local', capability: 'repository-activity', params: {} })
    controller.abort(new DOMException('Cancelled', 'AbortError'))
    port.emit(activity)
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(port.disconnect).toHaveBeenCalledOnce()
    expect(port.listenerCount()).toBe(0)
  })

  it('rejects missing browser integration, relative roots, and unsupported native data', async () => {
    vi.stubGlobal('chrome', undefined)
    const request = { config: { root: '/repositories' }, credentials: {}, signal: new AbortController().signal }
    await expect(localSource().connect(request)).rejects.toThrow('unpacked Frogpond')
    await expect(localSource().connect({ ...request, config: { root: './repositories' } })).rejects.toThrow('absolute path')
    const port = nativePort()
    vi.stubGlobal('chrome', { runtime: { connectNative: () => port } })
    const pending = localSource().connect(request)
    port.emit({ ...activity, repositories: [{ ...activity.repositories[0], remoteUrl: 'javascript:alert(1)' }] })
    await expect(pending).rejects.toThrow('unsupported response')
    expect(port.listenerCount()).toBe(0)
  })
})

describe('repository activity boundary', () => {
  it('rejects credential-bearing remote URLs, duplicate identities, and unsupported schemas', () => {
    expect(isRepositoryActivity(activity)).toBe(true)
    expect(isRepositoryActivity({ ...activity, version: 2 })).toBe(false)
    expect(isRepositoryActivity({ ...activity, repositories: [activity.repositories[0], activity.repositories[0]] })).toBe(false)
    expect(isRepositoryActivity({ ...activity, repositories: [{ ...activity.repositories[0], remoteUrl: 'https://secret:token@github.com/me/project' }] })).toBe(false)
  })
})
