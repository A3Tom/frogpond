import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Json, SourceRequest } from '../../../src/plugins/sdk'
import { createSource } from '../azure-source'
import { parsePipelineCatalog, parsePipelineDetails } from '../shared/pipelines'

const PROJECT = '12345678-1234-1234-1234-123456789abc'
const OTHER = '12345678-1234-1234-1234-123456789def'
const STAGE = '10000000-0000-0000-0000-000000000001'
const JOB = '10000000-0000-0000-0000-000000000002'
const TASK = '10000000-0000-0000-0000-000000000003'
function response(value: unknown, status = 200, headers?: HeadersInit) { return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } }) }
function list(values: unknown[], headers?: HeadersInit) { return response({ count: values.length, value: values }, 200, headers) }
function setup(config: Record<string, string> = { organization: 'pond', project: PROJECT }): SourceRequest { return { config, credentials: { token: 'private-token' }, signal: new AbortController().signal } }
function query(params: Json = { kind: 'catalog' }, request = setup()) { return { ...request, connectionId: 'work', capability: 'pipelines', params } }
function build(id = 50, status = 'inProgress', result?: string) { return { id, status, result, buildNumber: `Build ${id}`, definition: { id: 7, name: 'Deploy' }, project: { id: PROJECT, name: 'Work' }, sourceBranch: 'refs/heads/main', startTime: '2026-11-30T10:00:00Z', queueTime: '2026-11-30T09:59:00Z' } }
function definition(latestBuild: unknown = build()) { return { id: 7, name: 'Deploy', project: { id: PROJECT, name: 'Work' }, latestBuild } }
const runQuery = { kind: 'run', scope: PROJECT, pipelineId: '7', runId: '50' }
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('Azure DevOps pipeline source', () => {
  it('discovers definitions and keeps older concurrent runs alongside the latest run', async () => {
    const fetch = vi.fn(async (input: string) => input.includes('/definitions?') ? list([definition(build(51, 'completed', 'succeeded')), { ...definition(null), id: 8, name: 'Never run' }]) : list([build(50), build(49, 'notStarted'), build(48, 'postponed')]))
    vi.stubGlobal('fetch', fetch)
    const data = parsePipelineCatalog(await createSource().query(query()))
    expect(data.pipelines[0]).toMatchObject({ id: `${PROJECT}:7`, providerId: '7', scope: PROJECT, group: 'Work', url: `https://dev.azure.com/pond/${PROJECT}/_build?definitionId=7` })
    expect(data.pipelines[0]!.runs.map(run => [run.id, run.status])).toEqual([['50', 'running'], ['49', 'queued'], ['48', 'waiting'], ['51', 'succeeded']])
    expect(data.pipelines[1]!.runs).toEqual([])
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls.every(([url]) => !url.includes('/logs'))).toBe(true)
    expect(fetch.mock.calls[0]![0]).toContain('includeLatestBuilds=true')
    expect(fetch.mock.calls[1]![0]).toContain('statusFilter=inProgress%2CnotStarted%2Cpostponed%2Ccancelling')
  })

  it('discovers projects only when the connection does not select one and reports project-read access', async () => {
    const fetch = vi.fn(async (input: string) => input.includes('/_apis/projects?') ? list([{ id: PROJECT, name: 'Work' }]) : input.includes('/definitions?') ? list([definition(null)]) : list([]))
    vi.stubGlobal('fetch', fetch)
    expect(parsePipelineCatalog(await createSource().query(query({ kind: 'catalog' }, setup({ organization: 'pond' })))).pipelines).toHaveLength(1)
    expect(fetch.mock.calls[0]![0]).toContain('/pond/_apis/projects?')
    fetch.mockResolvedValue(response({ error: 'private-token' }, 403))
    await expect(createSource().query(query({ kind: 'catalog' }, setup({ organization: 'pond' })))).rejects.toThrow('Project and Team: Read')
  })

  it('uses a configured project name without discovery and encodes it safely', async () => {
    const fetch = vi.fn(async (input: string) => input.includes('/definitions?') ? list([definition(null)]) : list([]))
    vi.stubGlobal('fetch', fetch)
    await createSource().query(query({ kind: 'catalog' }, setup({ organization: 'pond', project: 'Work & tools' })))
    expect(fetch.mock.calls[0]![0]).toContain('/pond/Work%20%26%20tools/_apis/build/definitions?')
    expect(fetch.mock.calls.some(([url]) => url.includes('/_apis/projects'))).toBe(false)
  })

  it.each([
    ['completed', 'failed', 'failed'], ['completed', 'partiallySucceeded', 'partial'], ['completed', 'canceled', 'cancelled'], ['cancelling', undefined, 'running'], ['unexpected', undefined, 'unknown'],
  ])('maps build %s/%s to %s', async (status, result, expected) => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => input.includes('/definitions?') ? list([definition(build(50, status, result))]) : list([])))
    expect(parsePipelineCatalog(await createSource().query(query())).pipelines[0]!.runs[0]!.status).toBe(expected)
  })

  it('reads stages, jobs, task progress, and generates links without following API URLs or logs', async () => {
    const fetch = vi.fn(async (input: string) => input.includes('/timeline?') ? response({ records: [
      { id: STAGE, name: 'Build', type: 'Stage', state: 'inProgress', order: 1, log: { url: 'https://evil.test/logs' } },
      { id: JOB, parentId: STAGE, name: 'Tests', type: 'Job', state: 'inProgress', percentComplete: 40, order: 1 },
      { id: TASK, parentId: JOB, name: 'Install', type: 'Task', state: 'completed', result: 'succeeded', order: 1 },
      { id: OTHER, parentId: JOB, name: 'Test', type: 'Task', state: 'inProgress', order: 2 },
    ] }) : response({ ...build(), url: 'https://evil.test/run', _links: { web: { href: 'javascript:bad' } } }))
    vi.stubGlobal('fetch', fetch)
    const data = parsePipelineDetails(await createSource().query(query(runQuery)))
    expect(data.stages).toEqual([{ id: STAGE, name: 'Build', status: 'running' }])
    expect(data.jobs).toEqual([{ id: JOB, name: 'Tests', status: 'running', stageId: STAGE, progress: 40, steps: [{ id: TASK, name: 'Install', status: 'succeeded' }, { id: OTHER, name: 'Test', status: 'running' }] }])
    expect(fetch.mock.calls.map(([url]) => new URL(url).hostname)).toEqual(['dev.azure.com', 'dev.azure.com'])
    expect(JSON.stringify(data)).not.toContain('evil.test')
    expect(JSON.stringify(data)).not.toContain('private-token')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('retains classic job-only timeline status and handles a not-yet-created timeline', async () => {
    const fetch = vi.fn(async (input: string) => input.includes('/timeline?') ? response({ records: [{ id: JOB, name: 'Build', type: 'Job', state: 'completed', result: 'succeededWithIssues' }] }) : response(build()))
    vi.stubGlobal('fetch', fetch)
    const details = parsePipelineDetails(await createSource().query(query(runQuery)))
    expect(details.jobs[0]).toMatchObject({ status: 'partial', stageId: null, progress: null, steps: [] })
    expect(details.notices.join(' ')).toContain('without stage records')
    fetch.mockImplementation(async input => input.includes('/timeline?') ? response({}, 404) : response(build()))
    const pending = parsePipelineDetails(await createSource().query(query(runQuery)))
    expect(pending.jobs).toEqual([])
    expect(pending.notices.join(' ')).toContain('not published a timeline')
  })

  it('rejects mismatched runs and malformed timelines without fetching logs', async () => {
    const fetch = vi.fn(async (_input: string) => response({ ...build(), definition: { id: 8, name: 'Wrong' } }))
    vi.stubGlobal('fetch', fetch)
    await expect(createSource().query(query(runQuery))).rejects.toThrow('different pipeline')
    expect(fetch).toHaveBeenCalledTimes(1)
    fetch.mockImplementation(async input => input.includes('/timeline?') ? response({ records: [{ id: JOB, name: 'Build', type: 'Job', percentComplete: 101 }] }) : response(build()))
    await expect(createSource().query(query(runQuery))).rejects.toThrow('unsupported pipeline response')
  })

  it('checks query and connection scope before fetching', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(createSource().query(query({}))).rejects.toThrow('Unsupported pipelines query')
    await expect(createSource().query(query({ ...runQuery, scope: '../bad' }))).rejects.toThrow('identity')
    await expect(createSource().query(query({ ...runQuery, scope: OTHER }))).rejects.toThrow('different Azure DevOps project')
    await expect(createSource().query(query({ ...runQuery, runId: '50/../logs' }))).rejects.toThrow('Unsupported pipelines query')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps definition status when the active-runs request fails and explains incompleteness', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => input.includes('/definitions?') ? list([definition()]) : response({ token: 'private-token' }, 403)))
    const data = parsePipelineCatalog(await createSource().query(query()))
    expect(data.pipelines[0]!.runs[0]!.status).toBe('running')
    expect(data.notices.join(' ')).toContain('Build: Read')
    expect(data.notices.join(' ')).toContain('incomplete')
    expect(JSON.stringify(data)).not.toContain('private-token')
  })

  it('rejects authentication failures even after receiving definition status', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => input.includes('/definitions?') ? list([definition()]) : response({}, 401)))
    await expect(createSource().query(query())).rejects.toThrow('rejected this token')
  })

  it('notices continuation limits and retains enabled definitions without latest builds', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => input.includes('/definitions?') ? list([definition(null)], { 'x-ms-continuationtoken': 'more' }) : list([], { 'x-ms-continuationtoken': 'more' })))
    const data = parsePipelineCatalog(await createSource().query(query()))
    expect(data.pipelines[0]!.runs).toEqual([])
    expect(data.notices.join(' ')).toContain('only the first 100')
    expect(data.notices.join(' ')).toContain('some active runs are omitted')
  })

  it('supports Code-only connections and Build-only connections without changing their identities', async () => {
    const fetch = vi.fn(async (input: string) => input.includes('/git/repositories?') ? list([]) : list([]))
    vi.stubGlobal('fetch', fetch)
    await createSource().connect(setup())
    expect(fetch).toHaveBeenCalledTimes(1)
    fetch.mockImplementation(async input => input.includes('/git/repositories?') ? response({}, 403) : input.includes('/definitions?') ? list([definition()]) : list([]))
    await createSource().connect(setup())
    expect(fetch.mock.calls.some(([url]) => url.includes('/definitions?'))).toBe(true)
  })

  it('isolates concurrent connection credentials and observes cancellation', async () => {
    const fetch = vi.fn(async (input: string, init: RequestInit) => {
      expect(init.redirect).toBe('error')
      expect(init.credentials).toBe('omit')
      const org = new URL(input).pathname.split('/')[1]
      expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${btoa(`:${org}-token`)}`)
      return list([])
    })
    vi.stubGlobal('fetch', fetch)
    await Promise.all(['work', 'personal'].map(organization => createSource().query(query({ kind: 'catalog' }, { ...setup({ organization, project: PROJECT }), credentials: { token: `${organization}-token` } }))))
    const controller = new AbortController()
    controller.abort()
    await expect(createSource().query(query({ kind: 'catalog' }, { ...setup(), signal: controller.signal }))).rejects.toThrow()
    expect(fetch).toHaveBeenCalledTimes(4)
  })
})
