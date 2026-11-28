import { afterEach, describe, expect, it, vi } from 'vitest'
import { pageDetailsAccess, readPageDetails, requestPageDetailsAccess } from './browser'

const url = 'https://example.com/guide?view=all#start'
const signal = () => new AbortController().signal

function browser() {
  const api = {
    permissions: {
      contains: vi.fn().mockResolvedValue(true),
      request: vi.fn().mockResolvedValue(true),
    },
    history: {
      getVisits: vi.fn().mockResolvedValue([{ visitId: '1' }]),
      search: vi.fn().mockResolvedValue([{ url, title: '  The guide  ' }]),
    },
    runtime: { getURL: vi.fn((path: string) => `chrome-extension://extension-id${path}`) },
  }
  vi.stubGlobal('chrome', api)
  return api
}

afterEach(() => vi.unstubAllGlobals())

describe('browser page details', () => {
  it('reads the exact saved page and constructs an extension-local favicon URL', async () => {
    const api = browser()
    api.history.search.mockResolvedValue([
      { url: 'https://example.com/guide?view=all#other', title: 'Another hash route' },
      { url: 'https://example.com/guide?view=other#start', title: 'Another query' },
      { url: 'https://example.com/other', title: 'Another page' },
      { url, title: '  The guide  ' },
    ])
    const result = await readPageDetails(url, signal())
    expect(result.title).toBe('The guide')
    expect(api.permissions.contains).toHaveBeenCalledWith({ permissions: ['history', 'favicon'] })
    expect(api.history.getVisits).toHaveBeenCalledWith({ url })
    expect(api.history.search).toHaveBeenCalledWith({ text: url, startTime: 0, maxResults: 1_000 })
    const favicon = new URL(result.faviconUrl!)
    expect(favicon.protocol).toBe('chrome-extension:')
    expect(favicon.pathname).toBe('/_favicon/')
    expect(favicon.searchParams.get('pageUrl')).toBe(url)
    expect(favicon.searchParams.get('size')).toBe('32')
  })

  it('canonicalizes host and default port without changing page identity', async () => {
    const api = browser()
    api.history.search.mockResolvedValue([{ url: 'https://EXAMPLE.com:443/guide?view=all#start', title: 'Guide' }])
    expect((await readPageDetails('https://EXAMPLE.com:443/guide?view=all#start', signal())).title).toBe('Guide')
    expect(api.history.getVisits).toHaveBeenCalledWith({ url })
  })

  it('does not request a favicon or search titles for an unvisited page', async () => {
    const api = browser()
    api.history.getVisits.mockResolvedValue([])
    expect(await readPageDetails(url, signal())).toEqual({ title: '', faviconUrl: null })
    expect(api.history.search).not.toHaveBeenCalled()
    expect(api.runtime.getURL).not.toHaveBeenCalled()
  })

  it('keeps the address fallback if search has only other pages', async () => {
    const api = browser()
    api.history.search.mockResolvedValue([{ url: 'https://example.com/guide?view=all#other', title: 'Other page' }])
    const result = await readPageDetails(url, signal())
    expect(result.title).toBe('')
    expect(result.faviconUrl).toContain('chrome-extension://')
  })

  it('uses empty details without browser APIs or grants', async () => {
    vi.stubGlobal('chrome', undefined)
    expect(await pageDetailsAccess()).toBe('unavailable')
    expect(await readPageDetails(url, signal())).toEqual({ title: '', faviconUrl: null })
    const api = browser()
    api.permissions.contains.mockResolvedValue(false)
    expect(await pageDetailsAccess()).toBe('disabled')
    expect(await readPageDetails(url, signal())).toEqual({ title: '', faviconUrl: null })
    expect(api.history.getVisits).not.toHaveBeenCalled()
    // An optional API namespace may be absent until the permission is granted.
    vi.stubGlobal('chrome', { permissions: api.permissions })
    expect(await pageDetailsAccess()).toBe('disabled')
  })

  it('handles malformed APIs and failed permission checks', async () => {
    const api = browser()
    api.permissions.contains.mockRejectedValue(new Error('Permission unavailable'))
    expect(await pageDetailsAccess()).toBe('unavailable')
    vi.stubGlobal('chrome', { permissions: { contains: true, request: () => true } })
    expect(await pageDetailsAccess()).toBe('unavailable')
    expect(await requestPageDetailsAccess()).toBe(false)
  })

  it('requests permissions before the first await and handles denial or failure', async () => {
    const api = browser()
    const request = requestPageDetailsAccess()
    expect(api.permissions.request).toHaveBeenCalledWith({ permissions: ['history', 'favicon'] })
    expect(await request).toBe(true)
    api.permissions.request.mockResolvedValue(false)
    expect(await requestPageDetailsAccess()).toBe(false)
    api.permissions.request.mockRejectedValue(new Error('Denied'))
    expect(await requestPageDetailsAccess()).toBe(false)
  })

  it('rejects cancellation without delivering a late browser response', async () => {
    const api = browser()
    const controller = new AbortController()
    let finish!: (value: unknown) => void
    api.history.getVisits.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const result = readPageDetails(url, controller.signal)
    await vi.waitFor(() => expect(api.history.getVisits).toHaveBeenCalled())
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    finish([{ visitId: '1' }])
    await Promise.resolve()
    expect(api.history.search).not.toHaveBeenCalled()
    const before = new AbortController()
    before.abort()
    await expect(readPageDetails(url, before.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('sanitizes recoverable browser errors and rejects malformed response data', async () => {
    const api = browser()
    api.history.search.mockRejectedValue(new Error('Sensitive page URL'))
    await expect(readPageDetails(url, signal())).rejects.toThrow('Browser page details could not be read. Try refreshing the details.')
    api.history.getVisits.mockResolvedValue({ visitId: '1' })
    await expect(readPageDetails(url, signal())).rejects.toThrow('Browser page details could not be read.')
  })

  it('never returns executable, credentialed, or remote favicon URLs', async () => {
    const api = browser()
    for (const value of ['javascript:alert(1)', 'https://user:password@example.com/', 'not a URL']) {
      expect(await readPageDetails(value, signal())).toEqual({ title: '', faviconUrl: null })
    }
    expect(api.history.getVisits).not.toHaveBeenCalled()
    api.runtime.getURL.mockReturnValue('https://remote.example/_favicon/')
    await expect(readPageDetails(url, signal())).rejects.toThrow('Browser page details could not be read.')
  })
})
