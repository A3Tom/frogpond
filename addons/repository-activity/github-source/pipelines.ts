import type { Json, SourceRequest } from '../../../src/plugins/sdk'
import { isRecord } from '../shared/activity'
import { isActiveStatus, isFinishedStatus, validatePipelineQuery } from '../shared/pipelines'
import type { Pipeline, PipelineCatalog, PipelineDetails, PipelineJob, PipelineRun, PipelineStatus } from '../shared/pipelines'
import { github, GitHubRequestError, tokenFor } from './client'

const MAX_REPOSITORIES = 20
const MAX_PIPELINES = 100
const PAGE_SIZE = 100
const MAX_ACTIVE_PAGES = 2
const MAX_JOB_PAGES = 3
const CONCURRENCY = 4
const QUERY_BUDGET = 8_500
const ACTIVE_STATES = ['in_progress', 'queued', 'waiting', 'pending', 'requested']
const statusNotice = 'GitHub Actions exposes jobs and steps rather than stages. Progress counts completed steps, not elapsed execution time.'

function text(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0 && value.length <= 2048 && !/[\u0000-\u001f\u007f]/.test(value) }
function identifier(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 }
function scope(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const pieces = value.split('/')
  return pieces.length === 2 && /^[a-z\d](?:[a-z\d-]{0,38})$/i.test(pieces[0]!) && /^[a-z\d_.-]{1,100}$/i.test(pieces[1]!) && !['.', '..'].includes(pieces[1]!)
}
function pathFor(repository: string): string { return `/repos/${repository.split('/').map(encodeURIComponent).join('/')}` }

/** This filter affects pipeline discovery only; repository activity remains unchanged. */
export function configuredRepositories(value: string | undefined): string[] | undefined {
  if (!value?.trim()) return undefined
  const names = value.split(',').map(item => item.trim())
  if (names.length > MAX_REPOSITORIES || !names.every(scope)) throw new Error('Enter up to 20 comma-separated owner/repo names in Pipeline repositories in Customize.')
  return names.filter((name, index) => names.findIndex(value => value.toLowerCase() === name.toLowerCase()) === index)
}
function timestamp(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value))) throw new Error('GitHub returned an unsupported pipeline timestamp.')
  return new Date(value).toISOString()
}
function status(state: unknown, conclusion: unknown): PipelineStatus {
  if (!text(state) || conclusion !== null && conclusion !== undefined && !text(conclusion)) throw new Error('GitHub returned an unsupported pipeline status.')
  if (state === 'in_progress') return 'running'
  if (state === 'queued' || state === 'requested' || state === 'pending') return 'queued'
  if (state === 'waiting' || state === 'action_required') return 'waiting'
  if (state !== 'completed') return 'unknown'
  switch (conclusion) {
    case 'success': return 'succeeded'
    case 'failure': case 'timed_out': case 'startup_failure': return 'failed'
    case 'cancelled': case 'stale': return 'cancelled'
    case 'skipped': case 'neutral': return 'skipped'
    case 'action_required': return 'waiting'
    default: return 'unknown'
  }
}
interface Repository { id: number; name: string }
function repository(value: unknown): Repository {
  if (!isRecord(value) || !identifier(value.id) || !scope(value.full_name)) throw new Error('GitHub returned an unsupported repository entry for pipelines.')
  return { id: value.id, name: value.full_name }
}
function page(value: unknown, key: string): { total: number; items: unknown[] } {
  if (!isRecord(value) || !Number.isSafeInteger(value.total_count) || Number(value.total_count) < 0 || !Array.isArray(value[key])) throw new Error('GitHub returned an unsupported pipelines list response.')
  return { total: Number(value.total_count), items: value[key] }
}
function workflow(value: unknown, repo: Repository): Pipeline {
  if (!isRecord(value) || !identifier(value.id) || !text(value.name)) throw new Error('GitHub returned an unsupported workflow entry.')
  const leaf = typeof value.path === 'string' ? /^\.github\/workflows\/([^/\\\u0000-\u001f\u007f]+)$/.exec(value.path)?.[1] : undefined
  const workflowPath = leaf && !['.', '..'].includes(leaf) ? `/workflows/${encodeURIComponent(leaf)}` : ''
  return { id: `${repo.id}:${value.id}`, providerId: String(value.id), scope: repo.name, name: value.name, group: repo.name, url: `https://github.com/${repo.name}/actions${workflowPath}`, runs: [] }
}
function run(value: unknown, repositoryId: number, repositoryName: string): { workflowId: string; run: PipelineRun } {
  if (!isRecord(value) || !identifier(value.id) || !identifier(value.workflow_id) || !isRecord(value.repository) || value.repository.id !== repositoryId || !text(value.name) || value.head_branch !== null && value.head_branch !== undefined && !text(value.head_branch)) throw new Error('GitHub returned an unsupported workflow run entry.')
  const state = status(value.status, value.conclusion)
  const updatedAt = timestamp(value.updated_at)
  return { workflowId: String(value.workflow_id), run: {
    id: String(value.id), name: text(value.display_title) ? value.display_title : value.name,
    url: `https://github.com/${repositoryName}/actions/runs/${value.id}`, status: state,
    branch: typeof value.head_branch === 'string' ? value.head_branch : null,
    startedAt: timestamp(value.run_started_at), finishedAt: isFinishedStatus(state) ? updatedAt : null, updatedAt,
  } }
}
function sortRuns(items: PipelineRun[]): PipelineRun[] {
  return items.sort((a, b) => Number(isActiveStatus(b.status)) - Number(isActiveStatus(a.status)) || (Date.parse(b.updatedAt ?? '') || 0) - (Date.parse(a.updatedAt ?? '') || 0) || b.id.localeCompare(a.id))
}
async function workers<T>(items: T[], signal: AbortSignal, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (!signal.aborted) {
      const item = items[next++]
      if (item === undefined) return
      await work(item)
    }
  }))
}

async function catalog(request: SourceRequest, token: string, signal: AbortSignal): Promise<PipelineCatalog> {
  const notices = new Set([statusNotice])
  const specified = configuredRepositories(request.config.pipelineRepositories)
  const repositories: Repository[] = []
  let fatal: GitHubRequestError | undefined
  const failure = (): GitHubRequestError | undefined => fatal
  const errors: Error[] = []
  let finishedRequests = 0
  const failed = (error: unknown) => {
    if (signal.aborted) return
    const safe = error instanceof Error ? error : new Error('GitHub pipeline data could not be read.')
    errors.push(safe)
    if (error instanceof GitHubRequestError && (error.status === 401 || error.limited)) fatal = error
    notices.add(safe.message)
  }
  if (specified) {
    await workers(specified, signal, async name => {
      if (fatal) return
      try {
        const item = repository(await github(pathFor(name), token, signal))
        if (item.name.toLowerCase() !== name.toLowerCase()) throw new Error('GitHub returned an unexpected repository identity.')
        repositories.push(item)
      } catch (error) { failed(error) }
    })
    request.signal.throwIfAborted()
    if (!repositories.length) throw errors[0] ?? new Error('GitHub could not discover the selected repositories within the request time limit. Narrow Pipeline repositories in Customize and refresh.')
  } else {
    const result = await github(`/user/repos?${new URLSearchParams({ sort: 'pushed', direction: 'desc', affiliation: 'owner,collaborator,organization_member', per_page: String(MAX_REPOSITORIES), page: '1' })}`, token, signal)
    if (!Array.isArray(result)) throw new Error('GitHub returned an unsupported repository list for pipelines.')
    repositories.push(...result.slice(0, MAX_REPOSITORIES).map(repository))
    if (result.length >= MAX_REPOSITORIES) notices.add('Pipeline discovery is limited to the 20 most recently pushed accessible repositories. Set Pipeline repositories in Customize to include older repositories.')
  }
  request.signal.throwIfAborted()
  if (fatal) throw fatal
  if (new Set(repositories.map(item => item.id)).size !== repositories.length) throw new Error('GitHub returned duplicate repository identities for pipelines.')
  // Preserve configured order even when repository lookups finish out of order.
  if (specified) repositories.sort((a, b) => specified.findIndex(value => value.toLowerCase() === a.name.toLowerCase()) - specified.findIndex(value => value.toLowerCase() === b.name.toLowerCase()))
  const inventories = new Map<number, Pipeline[]>()
  await workers(repositories, signal, async repo => {
    if (fatal) return
    try {
      const result = page(await github(`${pathFor(repo.name)}/actions/workflows?per_page=${PAGE_SIZE}&page=1`, token, signal), 'workflows')
      const items = result.items.map(value => workflow(value, repo))
      if (new Set(items.map(item => item.id)).size !== items.length) throw new Error('GitHub returned duplicate workflow identities.')
      inventories.set(repo.id, items)
      finishedRequests++
      if (result.total > items.length) notices.add(`Only the first ${items.length} workflows in ${repo.name} are included.`)
    } catch (error) { failed(error) }
  })
  request.signal.throwIfAborted()
  const inventoryFailure = failure()
  if (inventoryFailure?.status === 401 || inventoryFailure && !finishedRequests) throw inventoryFailure
  if (!finishedRequests && repositories.length) throw errors[0] ?? new Error('GitHub could not discover pipelines within the request time limit. Narrow Pipeline repositories in Customize and refresh.')
  const pipelines = repositories.flatMap(repo => inventories.get(repo.id) ?? []).slice(0, MAX_PIPELINES)
  if ([...inventories.values()].reduce((sum, items) => sum + items.length, 0) > pipelines.length) notices.add(`Showing the first ${MAX_PIPELINES} workflows. Narrow Pipeline repositories in Customize.`)
  const byRepository = repositories.map(repo => ({ repo, pipelines: pipelines.filter(item => item.scope.toLowerCase() === repo.name.toLowerCase()) })).filter(item => item.pipelines.length)
  const byIdentity = new Map(pipelines.map(item => [item.id, item]))
  const mergeRun = (repo: Repository, value: unknown) => {
    const parsed = run(value, repo.id, repo.name)
    const pipeline = byIdentity.get(`${repo.id}:${parsed.workflowId}`)
    if (pipeline && !pipeline.runs.some(item => item.id === parsed.run.id)) pipeline.runs.push(parsed.run)
    return parsed
  }
  // Read each active state separately, so recent completed runs cannot hide older live runs.
  const activeRequests = byRepository.flatMap(({ repo }) => ACTIVE_STATES.map(state => ({ repo, state })))
  let activeFinished = 0
  await workers(activeRequests, signal, async ({ repo, state }) => {
    if (fatal) return
    try {
      let examined = 0
      for (let number = 1; number <= MAX_ACTIVE_PAGES; number++) {
        const result = page(await github(`${pathFor(repo.name)}/actions/runs?${new URLSearchParams({ status: state, per_page: String(PAGE_SIZE), page: String(number) })}`, token, signal), 'workflow_runs')
        for (const value of result.items) mergeRun(repo, value)
        examined += result.items.length
        if (examined >= result.total || result.items.length < PAGE_SIZE) break
        if (number === MAX_ACTIVE_PAGES) notices.add(`Active runs in ${repo.name} exceed the ${MAX_ACTIVE_PAGES * PAGE_SIZE}-run limit for ${state}; some are omitted.`)
      }
      activeFinished++
    } catch (error) { failed(error) }
  })
  let latestFinished = 0
  const latestRequests = byRepository.flatMap(({ repo, pipelines: items }) => items.map(pipeline => ({ repo, pipeline })))
  await workers(latestRequests, signal, async ({ repo, pipeline }) => {
    if (fatal) return
    try {
      const result = page(await github(`${pathFor(repo.name)}/actions/workflows/${pipeline.providerId}/runs?per_page=1&page=1`, token, signal), 'workflow_runs')
      for (const value of result.items) {
        const parsed = run(value, repo.id, repo.name)
        if (parsed.workflowId !== pipeline.providerId) throw new Error('GitHub returned a run from an unexpected workflow.')
        mergeRun(repo, value)
      }
      latestFinished++
    } catch (error) { failed(error) }
  })
  request.signal.throwIfAborted()
  const runFailure = failure()
  if (runFailure?.status === 401 || runFailure && !activeFinished && !latestFinished) throw runFailure
  if (errors.length || signal.aborted || activeFinished < activeRequests.length || latestFinished < latestRequests.length) notices.add('Some pipeline runs could not be read within the request or access limits. Results may be incomplete; narrow Pipeline repositories in Customize or refresh to try again.')
  pipelines.forEach(item => sortRuns(item.runs))
  return { version: 1, kind: 'github', scannedAt: new Date().toISOString(), notices: [...notices], pipelines }
}

function job(value: unknown, runId: string): PipelineJob {
  if (!isRecord(value) || !identifier(value.id) || String(value.run_id) !== runId || !text(value.name) || !Array.isArray(value.steps)) throw new Error('GitHub returned an unsupported workflow job entry.')
  const steps = value.steps.map(item => {
    if (!isRecord(item) || !identifier(item.number) || !text(item.name)) throw new Error('GitHub returned an unsupported workflow step entry.')
    return { id: String(item.number), name: item.name, status: status(item.status, item.conclusion) }
  })
  if (new Set(steps.map(item => item.id)).size !== steps.length) throw new Error('GitHub returned duplicate workflow step identities.')
  return { id: String(value.id), name: value.name, status: status(value.status, value.conclusion), stageId: null, progress: steps.length ? Math.round(100 * steps.filter(item => isFinishedStatus(item.status)).length / steps.length) : null, steps }
}
async function details(token: string, signal: AbortSignal, query: { scope: string; pipelineId: string; runId: string }): Promise<PipelineDetails> {
  if (!scope(query.scope)) throw new Error('Enter a valid owner/repo scope for pipeline progress.')
  const raw = await github(`${pathFor(query.scope)}/actions/runs/${query.runId}`, token, signal)
  if (!isRecord(raw) || !isRecord(raw.repository)) throw new Error('GitHub returned an unsupported workflow run entry.')
  const repo = repository(raw.repository)
  const item = run(raw, repo.id, repo.name)
  if (repo.name.toLowerCase() !== query.scope.toLowerCase() || item.workflowId !== query.pipelineId || item.run.id !== query.runId) throw new Error('GitHub returned progress for a different workflow run.')
  const notices = new Set([statusNotice])
  const jobs: PipelineJob[] = []
  for (let number = 1; number <= MAX_JOB_PAGES; number++) {
    const result = page(await github(`${pathFor(query.scope)}/actions/runs/${query.runId}/jobs?${new URLSearchParams({ filter: 'latest', per_page: String(PAGE_SIZE), page: String(number) })}`, token, signal), 'jobs')
    jobs.push(...result.items.map(value => job(value, query.runId)))
    if (jobs.length >= result.total || result.items.length < PAGE_SIZE) break
    if (number === MAX_JOB_PAGES) notices.add(`Showing the first ${jobs.length} jobs from the latest run attempt. Additional jobs are omitted.`)
  }
  if (new Set(jobs.map(item => item.id)).size !== jobs.length) throw new Error('GitHub returned duplicate workflow job identities.')
  return { version: 1, kind: 'github', pipelineId: query.pipelineId, runId: query.runId, stages: [], jobs, notices: [...notices] }
}

export async function queryPipelines(request: SourceRequest & { capability: string; params: Json }): Promise<Json> {
  const query = validatePipelineQuery(request.capability, request.params)
  const allowed = configuredRepositories(request.config.pipelineRepositories)
  if (query.kind === 'run' && allowed && !allowed.some(value => value.toLowerCase() === query.scope.toLowerCase())) throw new Error('This repository is outside this connection’s Pipeline repositories selection. Update it in Customize.')
  const token = tokenFor(request)
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(QUERY_BUDGET)])
  const result = query.kind === 'catalog' ? await catalog(request, token, signal) : await details(token, signal, query)
  request.signal.throwIfAborted()
  return result as unknown as Json
}
