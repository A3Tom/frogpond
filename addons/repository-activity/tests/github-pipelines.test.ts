import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Json } from '../../../src/plugins/sdk'
import { createSource } from '../github-source'
import { parsePipelineCatalog, parsePipelineDetails } from '../shared/pipelines'

const time = '2026-11-30T11:00:00Z'
const repo = { id: 7, full_name: 'team/project' }
const workflow = { id: 11, name: 'Build and test', state: 'active', path: '.github/workflows/build.yml', html_url: 'https://untrusted.invalid/workflow' }
function run(id = 71, state = 'in_progress', conclusion: string | null = null) {
  return { id, workflow_id: 11, name: 'Build and test', display_title: `Run ${id}`, status: state, conclusion, head_branch: 'feature/test', run_started_at: time, updated_at: time, repository: repo, html_url: 'https://untrusted.invalid/run' }
}
function request(params: Json = { kind: 'catalog' }, config: Record<string, string> = {}) {
  return { connectionId: 'work', config, credentials: { token: 'private-token' }, signal: new AbortController().signal, capability: 'pipelines', params }
}
function json(value: unknown, status = 200, headers?: Record<string, string>) { return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } }) }
function fixture(overrides: (url: URL, init?: RequestInit) => Response | undefined = () => undefined) {
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    const replacement = overrides(url, init)
    if (replacement) return replacement
    if (url.pathname === '/user/repos') return json([repo])
    if (url.pathname === '/repos/team/project') return json(repo)
    if (url.pathname.endsWith('/actions/workflows')) return json({ total_count: 1, workflows: [workflow] })
    if (url.pathname.endsWith('/workflows/11/runs')) return json({ total_count: 1, workflow_runs: [run(73, 'completed', 'success')] })
    if (url.pathname.endsWith('/actions/runs')) return json({ total_count: 0, workflow_runs: [] })
    if (/\/actions\/runs\/\d+$/.test(url.pathname)) return json(run(Number(url.pathname.split('/').at(-1))))
    if (url.pathname.endsWith('/jobs')) return json({ total_count: 0, jobs: [] })
    throw new Error(`Unexpected request ${url}`)
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('GitHub Actions pipelines source', () => {
  it('discovers accessible repositories, keeps concurrent active runs plus latest, and generates trusted links', async () => {
    const fetch = fixture(url => {
      if (url.pathname.endsWith('/actions/runs')) {
        const state = url.searchParams.get('status')
        const values = state === 'in_progress' ? [run(71), run(72)] : state === 'waiting' ? [run(74, 'waiting')] : []
        return json({ total_count: values.length, workflow_runs: values })
      }
    })
    const result = parsePipelineCatalog(await createSource().query(request()))
    expect(result.pipelines).toHaveLength(1)
    const pipeline = result.pipelines[0]!
    expect(pipeline).toMatchObject({ id: '7:11', providerId: '11', scope: 'team/project', group: 'team/project', url: 'https://github.com/team/project/actions/workflows/build.yml' })
    expect(pipeline.runs.map(item => item.id)).toEqual(['74', '72', '71', '73'])
    expect(pipeline.runs.map(item => item.status)).toEqual(['waiting', 'running', 'running', 'succeeded'])
    expect(pipeline.runs[0]!.url).toBe('https://github.com/team/project/actions/runs/74')
    expect(result.notices.join(' ')).toContain('rather than stages')
    expect(JSON.stringify(result)).not.toContain('private-token')
    expect(JSON.stringify(result)).not.toContain('untrusted.invalid')
    const list = new URL(fetch.mock.calls[0]![0])
    expect(list.pathname).toBe('/user/repos')
    expect(list.searchParams.get('affiliation')).toBe('owner,collaborator,organization_member')
    expect(fetch.mock.calls.every(([url, init]) => !url.includes('/logs') && init?.credentials === 'omit' && init.redirect === 'error')).toBe(true)
  })

  it('targets configured quiet repositories and keeps repository activity setup compatible', async () => {
    const fetch = fixture(url => url.pathname === '/user' ? json({ login: 'me' }) : undefined)
    const source = createSource()
    await source.connect({ config: {}, credentials: { token: 'private-token' }, signal: new AbortController().signal })
    const result = parsePipelineCatalog(await source.query(request({ kind: 'catalog' }, { pipelineRepositories: ' team/project, TEAM/project ' })))
    expect(result.pipelines[0]!.scope).toBe('team/project')
    expect(fetch.mock.calls.some(([url]) => new URL(url).pathname === '/user/repos')).toBe(false)
    expect(fetch.mock.calls.filter(([url]) => new URL(url).pathname === '/repos/team/project')).toHaveLength(1)
  })

  it.each(['../secret', 'team/..', 'https://github.com/team/project', 'team/project,', 'a/repo\nother/repo'])('rejects unsafe configured scopes %s before fetching', async pipelineRepositories => {
    const fetch = fixture()
    await expect(createSource().query(request({ kind: 'catalog' }, { pipelineRepositories }))).rejects.toThrow('owner/repo')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('returns explicit discovery and workflow caps', async () => {
    fixture(url => {
      if (url.pathname === '/user/repos') return json(Array.from({ length: 20 }, (_, index) => ({ id: index + 1, full_name: `team/repo-${index}` })))
      if (url.pathname.endsWith('/actions/workflows')) return json({ total_count: 8, workflows: Array.from({ length: 8 }, (_, index) => ({ id: index + 1, name: `Workflow ${index}` })) })
      if (url.pathname.endsWith('/runs')) return json({ total_count: 0, workflow_runs: [] })
    })
    const result = parsePipelineCatalog(await createSource().query(request()))
    expect(result.pipelines).toHaveLength(100)
    expect(result.notices.join(' ')).toContain('20 most recently pushed')
    expect(result.notices.join(' ')).toContain('first 100 workflows')
  })

  it('continues accessible repositories after a per-repository Actions permission denial', async () => {
    fixture(url => {
      if (url.pathname === '/user/repos') return json([repo, { id: 8, full_name: 'team/denied' }])
      if (url.pathname === '/repos/team/denied/actions/workflows') return json({ message: 'private-token and internal provider details' }, 403)
    })
    const result = parsePipelineCatalog(await createSource().query(request()))
    expect(result.pipelines).toHaveLength(1)
    expect(result.notices.join(' ')).toContain('Actions: Read')
    expect(result.notices.join(' ')).toContain('incomplete')
    expect(JSON.stringify(result)).not.toContain('private-token')
  })

  it('rejects revoked authentication and total permission failures so stale cache can be retained', async () => {
    fixture(url => url.pathname.endsWith('/actions/runs') ? json({ message: 'private-token' }, 401) : undefined)
    await expect(createSource().query(request())).rejects.toThrow('rejected this token')
    fixture(url => url.pathname.endsWith('/actions/workflows') ? json({ message: 'private-token' }, 403) : undefined)
    await expect(createSource().query(request())).rejects.toThrow('denied access')
  })

  it('stops rate-limited work and rejects when no run reads can succeed', async () => {
    const fetch = fixture(url => url.pathname.endsWith('/actions/runs') ? json({ message: 'private-token' }, 403, { 'x-ratelimit-remaining': '0' }) : undefined)
    await expect(createSource().query(request())).rejects.toThrow('request limit')
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(6)
  })

  it('validates run ownership and rejects malformed job/status/step payloads', async () => {
    fixture(url => /\/actions\/runs\/\d+$/.test(url.pathname) ? json({ ...run(), workflow_id: 999 }) : undefined)
    await expect(createSource().query(request({ kind: 'run', scope: 'team/project', pipelineId: '11', runId: '71' }))).rejects.toThrow('different workflow run')
    fixture(url => url.pathname.endsWith('/jobs') ? json({ total_count: 1, jobs: [{ id: 80, run_id: 71, name: 'Build', status: null, conclusion: null, steps: [] }] }) : undefined)
    await expect(createSource().query(request({ kind: 'run', scope: 'team/project', pipelineId: '11', runId: '71' }))).rejects.toThrow('unsupported pipeline status')
  })

  it('reads latest-attempt job and step progress without stage invention or logs', async () => {
    const fetch = fixture(url => {
      if (url.pathname.endsWith('/jobs')) return json({ total_count: 3, jobs: [
        { id: 80, run_id: 71, name: 'Build', status: 'in_progress', conclusion: null, steps: [
          { number: 1, name: 'Checkout', status: 'completed', conclusion: 'success' },
          { number: 2, name: 'Compile', status: 'in_progress', conclusion: null },
          { number: 3, name: 'Publish', status: 'queued', conclusion: null },
        ] },
        { id: 81, run_id: 71, name: 'Lint', status: 'completed', conclusion: 'failure', steps: [{ number: 1, name: 'Lint', status: 'completed', conclusion: 'failure' }] },
        { id: 82, run_id: 71, name: 'Deploy', status: 'waiting', conclusion: null, steps: [] },
      ] })
    })
    const result = parsePipelineDetails(await createSource().query(request({ kind: 'run', scope: 'team/project', pipelineId: '11', runId: '71' })))
    expect(result.stages).toEqual([])
    expect(result.jobs.map(item => item.status)).toEqual(['running', 'failed', 'waiting'])
    expect(result.jobs.map(item => item.progress)).toEqual([33, 100, null])
    expect(result.jobs[0]!.steps.map(item => item.status)).toEqual(['succeeded', 'running', 'queued'])
    expect(new URL(fetch.mock.calls[1]![0]).searchParams.get('filter')).toBe('latest')
    expect(fetch.mock.calls.every(([url]) => !url.includes('logs'))).toBe(true)
  })

  it('paginates latest-attempt jobs and states the bounded matrix-job limit', async () => {
    let pageCount = 0
    fixture(url => {
      if (url.pathname.endsWith('/jobs')) {
        pageCount++
        return json({ total_count: 350, jobs: Array.from({ length: 100 }, (_, index) => ({ id: pageCount * 100 + index, run_id: 71, name: `Job ${index}`, status: 'queued', conclusion: null, steps: [] })) })
      }
    })
    const result = parsePipelineDetails(await createSource().query(request({ kind: 'run', scope: 'team/project', pipelineId: '11', runId: '71' })))
    expect(pageCount).toBe(3)
    expect(result.jobs).toHaveLength(300)
    expect(result.notices.join(' ')).toContain('Additional jobs are omitted')
  })

  it('rejects malformed query paths before making a request and honours pre-cancelled requests', async () => {
    const fetch = fixture()
    const cases: Json[] = [{ kind: 'run', scope: 'team/..', pipelineId: '11', runId: '71' }, { kind: 'run', scope: 'team/project', pipelineId: '../11', runId: '71' }, { kind: 'catalog', extra: true }]
    for (const params of cases) {
      await expect(createSource().query(request(params))).rejects.toThrow()
    }
    const controller = new AbortController()
    controller.abort(new DOMException('Cancelled', 'AbortError'))
    await expect(createSource().query({ ...request(), signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps credentials and results separate between concurrent named connections', async () => {
    fixture((url, init) => {
      const token = new Headers(init?.headers).get('authorization')!
      if (url.pathname === '/user/repos') return json([token === 'Bearer first-secret' ? repo : { id: 8, full_name: 'personal/project' }])
      if (url.pathname.endsWith('/runs')) return json({ total_count: 0, workflow_runs: [] })
    })
    const source = createSource()
    const results = await Promise.all(['first-secret', 'second-secret'].map(token => source.query({ ...request(), credentials: { token }, connectionId: token })))
    expect(parsePipelineCatalog(results[0]).pipelines[0]!.group).toBe('team/project')
    expect(parsePipelineCatalog(results[1]).pipelines[0]!.group).toBe('personal/project')
    expect(JSON.stringify(results)).not.toContain('secret')
  })


  it('keeps discovered inventory when the internal time budget expires, while caller cancellation still rejects', async () => {
    const budget = new AbortController()
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(budget.signal)
    let activeStarted: () => void = () => {}
    const started = new Promise<void>(resolve => { activeStarted = resolve })
    const base = fixture()
    const baseline = base.getMockImplementation()!
    base.mockImplementation(async (input, init) => {
      if (new URL(input).pathname.endsWith('/actions/runs')) {
        activeStarted()
        return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Budget elapsed', 'AbortError')), { once: true }))
      }
      return baseline(input, init)
    })
    const pending = createSource().query(request())
    await started
    budget.abort(new DOMException('Budget elapsed', 'TimeoutError'))
    const result = parsePipelineCatalog(await pending)
    expect(result.pipelines).toHaveLength(1)
    expect(result.pipelines[0]!.runs).toEqual([])
    expect(result.notices.join(' ')).toContain('incomplete')
  })

  it('does not let a latest-run identity mismatch pollute another workflow', async () => {
    fixture(url => {
      if (url.pathname.endsWith('/actions/workflows')) return json({ total_count: 2, workflows: [workflow, { ...workflow, id: 12, name: 'Other workflow' }] })
      if (url.pathname.endsWith('/workflows/11/runs')) return json({ total_count: 1, workflow_runs: [{ ...run(), workflow_id: 12 }] })
      if (url.pathname.endsWith('/workflows/12/runs')) return json({ total_count: 0, workflow_runs: [] })
    })
    const result = parsePipelineCatalog(await createSource().query(request()))
    expect(result.pipelines.every(item => item.runs.length === 0)).toBe(true)
    expect(result.notices.join(' ')).toContain('unexpected workflow')
  })

  it('honours the configured repository scope for detail reads before accessing GitHub', async () => {
    const fetch = fixture()
    await expect(createSource().query(request({ kind: 'run', scope: 'other/private', pipelineId: '11', runId: '71' }, { pipelineRepositories: 'team/project' }))).rejects.toThrow('outside this connection')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('cancels outstanding reads and sanitizes transport/provider failures', async () => {
    const controller = new AbortController()
    const fetch = vi.fn(async (_input: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('private-token')), { once: true })
    }))
    vi.stubGlobal('fetch', fetch)
    const pending = createSource().query({ ...request(), signal: controller.signal })
    controller.abort(new DOMException('Cancelled', 'AbortError'))
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('private-token in request details')))
    await expect(createSource().query(request())).rejects.toThrow('could not be reached')
  })
})
