import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SourceRequest } from '../../../src/plugins/sdk'
import { createSource } from '../azure-source'
import { parseRepositoryActivity } from '../shared/activity'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const timestamp = '2026-11-27T12:00:00.000Z'
const projectId = '11111111-1111-1111-1111-111111111111'
const id = (number: number) => `00000000-0000-0000-0000-${String(number).padStart(12, '0')}`
const repository = (number: number, name = `repo-${number}`) => ({
  id: id(number), name, project: { id: projectId, name: 'My Project' }, defaultBranch: 'refs/heads/feature/test',
  remoteUrl: 'https://untrusted.invalid/do-not-use',
})
const commit = (date = timestamp) => ({ commitId: 'a'.repeat(40), committer: { date }, author: { date: '2001-01-01T00:00:00Z' } })
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
const list = (value: unknown[]) => json({ count: value.length, value })
const request = (organization = 'first', token = 'first-secret'): SourceRequest => ({
  config: { organization }, credentials: { token }, signal: new AbortController().signal,
})
const query = (setup = request()) => ({ ...setup, connectionId: setup.config.organization!, capability: 'repository-activity', params: {} })

describe('Azure DevOps source', () => {
  it('isolates simultaneous organizations and tokens, uses the default branch, and returns safe sorted repositories', async () => {
    const fetch = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input)
      const organization = url.pathname.split('/')[1]
      expect(url.origin).toBe('https://dev.azure.com')
      expect(init?.credentials).toBe('omit')
      expect(init?.redirect).toBe('error')
      expect(new Headers(init?.headers).get('authorization')).toBe(`Basic ${btoa(`:${organization}-secret`)}`)
      expect(url.searchParams.get('api-version')).toBe('7.1')
      if (url.pathname.endsWith('/repositories')) return list([repository(1), repository(2), { ...repository(3), defaultBranch: undefined }])
      expect(url.searchParams.get('$top')).toBe('1')
      expect(url.searchParams.get('searchCriteria.itemVersion.version')).toBe('feature/test')
      expect(url.searchParams.get('searchCriteria.itemVersion.versionType')).toBe('branch')
      return list([commit(url.pathname.includes(id(2)) ? timestamp : '2026-11-25T00:00:00Z')])
    })
    vi.stubGlobal('fetch', fetch)
    const source = createSource()
    const responses = await Promise.all(['first', 'second'].map(organization => source.query(query(request(organization, `${organization}-secret`)))))
    for (const [index, value] of responses.entries()) {
      const result = parseRepositoryActivity(value)
      expect(result.kind).toBe('azure')
      expect(result.repositories.map(item => item.id)).toEqual([id(2), id(1), id(3)])
      expect(result.repositories[0]).toMatchObject({ branch: 'feature/test', lastActivityAt: timestamp, lastCommitAt: timestamp, localPath: null, dirty: null })
      expect(result.repositories[0]?.fullName).toBe(`${index === 0 ? 'first' : 'second'}/My Project/repo-2`)
      expect(result.repositories[0]?.remoteUrl).toBe(`https://dev.azure.com/${index === 0 ? 'first' : 'second'}/${projectId}/_git/${id(2)}`)
      expect(result.repositories[2]?.lastActivityAt).toBeNull()
      expect(JSON.stringify(result)).not.toContain('secret')
      expect(JSON.stringify(result)).not.toContain('untrusted')
      expect(result.notices[0]).toContain('any author')
    }
    expect(fetch).toHaveBeenCalledTimes(6)
  })

  it('accepts an official organization URL and encodes an optional project name as one path segment', async () => {
    const fetch = vi.fn().mockResolvedValue(list([]))
    vi.stubGlobal('fetch', fetch)
    const connection = request('https://dev.azure.com/team-name/')
    connection.config.project = 'My Project #1'
    await expect(createSource().connect(connection)).resolves.toBeUndefined()
    expect(fetch.mock.calls[0]?.[0]).toBe('https://dev.azure.com/team-name/My%20Project%20%231/_apis/git/repositories?api-version=7.1')
  })

  it.each(['https://example.com/team', 'http://dev.azure.com/team', 'https://dev.azure.com/team/project', 'https://secret@dev.azure.com/team', 'https://dev.azure.com/team?token=secret', 'https://team.visualstudio.com', '../team'])('rejects unsupported organization setup %s before sending credentials', async organization => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(createSource().connect(request(organization))).rejects.toThrow('organization')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects bad project/token/query setup without a request', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const connection = request()
    connection.config.project = '../project'
    await expect(createSource().connect(connection)).rejects.toThrow('project name or ID')
    await expect(createSource().connect(request('first', 'bad\nsecret'))).rejects.toThrow('valid Azure DevOps personal access token')
    await expect(createSource().query({ ...query(), capability: 'pipelines' })).rejects.toThrow('does not support')
    await expect(createSource().query({ ...query(), params: { token: 'secret' } })).rejects.toThrow('empty parameter')
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    { count: 2, value: [repository(1)] },
    { count: 1, value: [{ ...repository(1), id: '../injected-path' }] },
    { count: 1, value: [{ ...repository(1), project: { id: projectId, name: null } }] },
    { count: 1, value: [{ ...repository(1), defaultBranch: 'main' }] },
    { count: 2, value: [repository(1), repository(1)] },
  ])('validates inventory data at runtime', async value => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(value)))
    await expect(createSource().query(query())).rejects.toThrow(/unsupported|duplicate/)
  })

  it('keeps empty repositories, skips disabled entries, and retains inventory when some activity fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (input.includes('/repositories?')) return list([repository(1), repository(2), { ...repository(3), defaultBranch: null }, { ...repository(4), isDisabled: true }])
      if (input.includes(id(1))) return list([commit('not-a-date')])
      return list([])
    }))
    const result = parseRepositoryActivity(await createSource().query(query()))
    expect(result.repositories).toHaveLength(3)
    expect(result.repositories.every(item => item.lastActivityAt === null)).toBe(true)
    expect(result.notices.some(notice => notice.includes('1 repositories'))).toBe(true)
  })

  it.each([[401, 'rejected this token'], [403, 'Code: Read'], [404, 'could not find'], [429, 'request limit'], [503, 'HTTP 503']])('provides useful sanitized HTTP %s errors', async (status, message) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ message: 'private-secret-and-server-details' }, Number(status))))
    const pending = createSource().connect(request())
    await expect(pending).rejects.toThrow(String(message))
    await expect(pending).rejects.not.toThrow('private-secret')
  })

  it('sanitizes network errors and unreadable success responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('first-secret in transport diagnostics')))
    const failed = createSource().connect(request())
    await expect(failed).rejects.toThrow('could not be reached')
    await expect(failed).rejects.not.toThrow('first-secret')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>sign in</html>')))
    await expect(createSource().connect(request())).rejects.toThrow('unreadable response')
  })

  it.each([401, 403, 429])('rejects HTTP %s when no activity can be read so the broker can retain stale data', async status => {
    const fetch = vi.fn(async (input: string) => input.includes('/repositories?')
      ? list(Array.from({ length: 12 }, (_, index) => repository(index + 1)))
      : json({ message: 'private-secret' }, status))
    vi.stubGlobal('fetch', fetch)
    const pending = createSource().query(query())
    await expect(pending).rejects.toThrow(/rejected this token|Code: Read|request limit/)
    await expect(pending).rejects.not.toThrow('private-secret')
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(status === 403 ? 13 : 5)
  })

  it('continues past forbidden repositories to read other accessible activity', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (input.includes('/repositories?')) return list(Array.from({ length: 5 }, (_, index) => repository(index + 1)))
      return input.includes(id(5)) ? list([commit()]) : json({}, 403)
    }))
    const result = parseRepositoryActivity(await createSource().query(query()))
    expect(result.repositories[0]).toMatchObject({ id: id(5), lastActivityAt: timestamp })
    expect(result.notices.some(notice => notice.includes('denied access'))).toBe(true)
  })

  it('retains successful activity when another repository hits a rate limit', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (input.includes('/repositories?')) return list([repository(1), repository(2)])
      return input.includes(id(1)) ? list([commit()]) : json({}, 429)
    }))
    const result = parseRepositoryActivity(await createSource().query(query()))
    expect(result.repositories[0]?.lastActivityAt).toBe(timestamp)
    expect(result.repositories[1]?.lastActivityAt).toBeNull()
    expect(result.notices.some(notice => notice.includes('request limit'))).toBe(true)
  })

  it('honors cancellation before requests and ignores a response delivered after cancellation', async () => {
    const controller = new AbortController()
    controller.abort(new DOMException('Cancelled', 'AbortError'))
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(createSource().query(query({ ...request(), signal: controller.signal }))).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetch).not.toHaveBeenCalled()
    const lateController = new AbortController()
    vi.stubGlobal('fetch', vi.fn(async () => {
      lateController.abort(new DOMException('Cancelled', 'AbortError'))
      return list([repository(1)])
    }))
    await expect(createSource().query(query({ ...request(), signal: lateController.signal }))).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('bounds concurrent commit requests and reports an explicit repository limit', async () => {
    let active = 0
    let maximum = 0
    const fetch = vi.fn(async (input: string) => {
      if (input.includes('/repositories?')) return list(Array.from({ length: 205 }, (_, index) => repository(index + 1)))
      active++
      maximum = Math.max(maximum, active)
      await Promise.resolve()
      active--
      return list([commit()])
    })
    vi.stubGlobal('fetch', fetch)
    const result = parseRepositoryActivity(await createSource().query(query()))
    expect(maximum).toBe(4)
    expect(result.repositories).toHaveLength(200)
    expect(fetch).toHaveBeenCalledTimes(201)
    expect(result.notices.some(notice => notice.includes('200 of 205'))).toBe(true)
  })

  it('stops starting work at its own budget and returns the received inventory with an incomplete-activity notice', async () => {
    const budget = new AbortController()
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(budget.signal)
    const fetch = vi.fn(async (input: string) => {
      if (input.includes('/repositories?')) return list(Array.from({ length: 10 }, (_, index) => repository(index + 1)))
      budget.abort(new DOMException('Time budget reached', 'TimeoutError'))
      return list([commit()])
    })
    vi.stubGlobal('fetch', fetch)
    const result = parseRepositoryActivity(await createSource().query(query()))
    expect(result.repositories).toHaveLength(10)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(result.repositories.every(item => item.lastActivityAt === null)).toBe(true)
    expect(result.notices.some(notice => notice.includes('within the request or access limits'))).toBe(true)
  })
})
