import type { SourceRequest } from '../../../src/plugins/sdk'
import { isRecord } from '../shared/activity'
import { isActiveStatus, type Pipeline, type PipelineCatalog, type PipelineDetails, type PipelineJob, type PipelineQuery, type PipelineRun, type PipelineStage, type PipelineStatus } from '../shared/pipelines'
import { azure, AzureRequestError, type AzureSetup } from './client'

const GUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i
const MAX_PROJECTS = 20
const MAX_DEFINITIONS = 100
const MAX_ACTIVE_RUNS = 200
const invalid = () => new Error('Azure DevOps returned an unsupported pipeline response.')
type Project = { id: string; name: string }
function text(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0 && value.length <= 2048 && !/[\u0000-\u001f\u007f]/.test(value) }
function numericId(value: unknown): value is number { return Number.isSafeInteger(value) && Number(value) > 0 }
function project(value: unknown): Project {
  if (!isRecord(value) || typeof value.id !== 'string' || !GUID.test(value.id) || !text(value.name)) throw invalid()
  return { id: value.id, name: value.name }
}
function timestamp(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value))) throw invalid()
  return new Date(value).toISOString()
}
function buildStatus(status: unknown, result: unknown): PipelineStatus {
  if (status === 'inProgress' || status === 'cancelling') return 'running'
  if (status === 'notStarted') return 'queued'
  if (status === 'postponed') return 'waiting'
  if (status === 'completed') {
    if (result === 'succeeded') return 'succeeded'
    if (result === 'partiallySucceeded') return 'partial'
    if (result === 'failed') return 'failed'
    if (result === 'canceled') return 'cancelled'
  }
  if (status !== undefined && typeof status !== 'string' || result !== undefined && result !== null && typeof result !== 'string') throw invalid()
  return 'unknown'
}
function baseUrl(client: AzureSetup, scope: string): string { return `https://dev.azure.com/${encodeURIComponent(client.organization)}/${encodeURIComponent(scope)}` }
function build(value: unknown, client: AzureSetup, expected?: { scope: string; definitionId: string }): { run: PipelineRun; project: Project; definitionId: string; definitionName: string } {
  if (!isRecord(value) || !numericId(value.id) || !isRecord(value.definition) || !numericId(value.definition.id) || !text(value.definition.name)) throw invalid()
  const owner = project(value.project)
  if (expected && (owner.id.toLowerCase() !== expected.scope.toLowerCase() || String(value.definition.id) !== expected.definitionId)) throw new Error('Azure DevOps returned a run for a different pipeline.')
  if (value.sourceBranch !== undefined && value.sourceBranch !== null && !text(value.sourceBranch) || value.buildNumber !== undefined && !text(value.buildNumber)) throw invalid()
  return {
    project: owner, definitionId: String(value.definition.id), definitionName: value.definition.name,
    run: {
      id: String(value.id), name: value.buildNumber as string | undefined ?? `Run ${value.id}`,
      url: `${baseUrl(client, owner.id)}/_build/results?buildId=${value.id}`,
      status: buildStatus(value.status, value.result),
      branch: typeof value.sourceBranch === 'string' ? value.sourceBranch.replace(/^refs\/heads\//, '') : null,
      startedAt: timestamp(value.startTime), finishedAt: timestamp(value.finishTime), updatedAt: timestamp(value.lastChangedDate ?? value.finishTime ?? value.startTime ?? value.queueTime),
    },
  }
}
async function list(client: AzureSetup, path: string, params: URLSearchParams, signal: AbortSignal): Promise<{ values: unknown[]; more: boolean }> {
  let more = false
  const value = await azure(client, path, params, signal, headers => { more = Boolean(headers.get('x-ms-continuationtoken')) })
  if (!isRecord(value) || !Array.isArray(value.value) || !Number.isSafeInteger(value.count) || value.count !== value.value.length) throw invalid()
  return { values: value.value, more }
}
function definition(value: unknown, client: AzureSetup): Pipeline {
  if (!isRecord(value) || !numericId(value.id) || !text(value.name)) throw invalid()
  const owner = project(value.project)
  const pipeline: Pipeline = { id: `${owner.id.toLowerCase()}:${value.id}`, providerId: String(value.id), scope: owner.id, name: value.name, group: owner.name, url: `${baseUrl(client, owner.id)}/_build?definitionId=${value.id}`, runs: [] }
  if (value.latestBuild !== undefined && value.latestBuild !== null) pipeline.runs.push(build(value.latestBuild, client, { scope: owner.id, definitionId: String(value.id) }).run)
  return pipeline
}

async function projects(client: AzureSetup, signal: AbortSignal, notices: Set<string>): Promise<string[]> {
  if (client.project) return [client.project]
  let response: Awaited<ReturnType<typeof list>>
  try { response = await list(client, '/_apis/projects', new URLSearchParams({ '$top': String(MAX_PROJECTS + 1) }), signal) }
  catch (error) {
    if (error instanceof AzureRequestError && error.status === 403) throw new Error('Azure DevOps project discovery was denied. Add Project and Team: Read to this token, or set a project name or ID in Customize.')
    throw error
  }
  const values = response.values.map(project)
  if (new Set(values.map(value => value.id.toLowerCase())).size !== values.length) throw invalid()
  if (response.more || values.length > MAX_PROJECTS) notices.add(`Showing the first ${MAX_PROJECTS} accessible projects. Set a project in the connection to narrow discovery.`)
  return values.slice(0, MAX_PROJECTS).map(value => value.id)
}

export async function pipelineCatalog(client: AzureSetup, signal: AbortSignal, callerSignal: AbortSignal): Promise<PipelineCatalog> {
  const notices = new Set<string>(['Azure DevOps includes YAML and classic build pipelines. Classic Release pipelines are not included.'])
  const scopes = await projects(client, signal, notices)
  const pipelines: Pipeline[] = []
  let next = 0
  let successful = 0
  let stop = false
  let failure: unknown
  await Promise.all(Array.from({ length: Math.min(4, scopes.length) }, async () => {
    while (!signal.aborted && !stop) {
      const scope = scopes[next++]
      if (!scope) return
      let items: Pipeline[] = []
      try {
        const definitions = await list(client, `/${encodeURIComponent(scope)}/_apis/build/definitions`, new URLSearchParams({ '$top': String(MAX_DEFINITIONS + 1), includeLatestBuilds: 'true' }), signal)
        items = definitions.values.slice(0, MAX_DEFINITIONS).map(value => definition(value, client))
        if (new Set(items.map(value => value.id)).size !== items.length) throw invalid()
        if (GUID.test(scope) && items.some(value => value.scope.toLowerCase() !== scope.toLowerCase())) throw invalid()
        if (definitions.more || definitions.values.length > MAX_DEFINITIONS) notices.add(`A project has more than ${MAX_DEFINITIONS} pipelines; only the first ${MAX_DEFINITIONS} definitions and pipelines with returned active runs are shown.`)
        // This separate read prevents an older concurrent run disappearing behind a newer run.
        const active = await list(client, `/${encodeURIComponent(scope)}/_apis/build/builds`, new URLSearchParams({ statusFilter: 'inProgress,notStarted,postponed,cancelling', '$top': String(MAX_ACTIVE_RUNS + 1), queryOrder: 'queueTimeDescending' }), signal)
        if (active.more || active.values.length > MAX_ACTIVE_RUNS) notices.add(`A project has more than ${MAX_ACTIVE_RUNS} active runs; some active runs are omitted.`)
        for (const value of active.values.slice(0, MAX_ACTIVE_RUNS)) {
          const item = build(value, client)
          if (GUID.test(scope) && item.project.id.toLowerCase() !== scope.toLowerCase()) throw invalid()
          if (!isActiveStatus(item.run.status)) throw invalid()
          let pipeline = items.find(candidate => candidate.providerId === item.definitionId && candidate.scope.toLowerCase() === item.project.id.toLowerCase())
          if (!pipeline) {
            pipeline = { id: `${item.project.id.toLowerCase()}:${item.definitionId}`, providerId: item.definitionId, scope: item.project.id, name: item.definitionName, group: item.project.name, url: `${baseUrl(client, item.project.id)}/_build?definitionId=${item.definitionId}`, runs: [] }
            items.push(pipeline)
          }
          const index = pipeline.runs.findIndex(run => run.id === item.run.id)
          if (index < 0) pipeline.runs.push(item.run)
          else pipeline.runs[index] = item.run
        }
        successful++
      } catch (error) {
        if (error instanceof AzureRequestError && error.status === 401) { stop = true; failure = error }
        else {
          failure ??= error
          if (error instanceof AzureRequestError && error.status === 429) stop = true
        }
        if (!signal.aborted) notices.add(error instanceof AzureRequestError ? error.message : 'Some pipeline status could not be read. Refresh to try again.')
      }
      pipelines.push(...items)
    }
  }))
  callerSignal.throwIfAborted()
  if (failure instanceof AzureRequestError && failure.status === 401) throw failure
  if (scopes.length && successful === 0 && pipelines.length === 0) throw failure ?? new Error('Azure DevOps pipelines could not be read before the request timed out. Refresh to try again.')
  if (successful < scopes.length) notices.add('Some projects or active runs could not be read within the request or access limits. The list may be incomplete; refresh to try again.')
  if (new Set(pipelines.map(value => value.id)).size !== pipelines.length) throw invalid()
  for (const pipeline of pipelines) pipeline.runs.sort((left, right) => Number(isActiveStatus(right.status)) - Number(isActiveStatus(left.status)) || (Date.parse(right.updatedAt ?? '') || 0) - (Date.parse(left.updatedAt ?? '') || 0))
  return { version: 1, kind: 'azure', scannedAt: new Date().toISOString(), notices: [...notices], pipelines: pipelines.sort((left, right) => left.group.localeCompare(right.group) || left.name.localeCompare(right.name)) }
}

type TimelineRecord = { id: string; name: string; type: string; parentId: string | null; status: PipelineStatus; progress: number | null; order: number }
function record(value: unknown): TimelineRecord {
  if (!isRecord(value) || typeof value.id !== 'string' || !GUID.test(value.id) || !text(value.name) || !text(value.type) || value.parentId !== undefined && value.parentId !== null && (typeof value.parentId !== 'string' || !GUID.test(value.parentId))) throw invalid()
  if (value.percentComplete !== undefined && value.percentComplete !== null && (typeof value.percentComplete !== 'number' || !Number.isFinite(value.percentComplete) || value.percentComplete < 0 || value.percentComplete > 100)) throw invalid()
  if (value.order !== undefined && (!Number.isSafeInteger(value.order) || Number(value.order) < 0)) throw invalid()
  let status: PipelineStatus = 'unknown'
  if (value.state === 'pending') status = 'queued'
  else if (value.state === 'inProgress') status = 'running'
  else if (value.state === 'completed') {
    const map: Record<string, PipelineStatus> = { succeeded: 'succeeded', succeededWithIssues: 'partial', failed: 'failed', canceled: 'cancelled', skipped: 'skipped', abandoned: 'cancelled' }
    status = typeof value.result === 'string' ? map[value.result] ?? 'unknown' : 'unknown'
  } else if (value.state !== undefined && typeof value.state !== 'string') throw invalid()
  return { id: value.id.toLowerCase(), name: value.name, type: value.type.toLowerCase(), parentId: typeof value.parentId === 'string' ? value.parentId.toLowerCase() : null, status, progress: typeof value.percentComplete === 'number' ? value.percentComplete : null, order: Number(value.order ?? 0) }
}
export async function pipelineDetails(client: AzureSetup, query: Extract<PipelineQuery, { kind: 'run' }>, request: SourceRequest, signal: AbortSignal): Promise<PipelineDetails> {
  if (!GUID.test(query.scope) || !/^[1-9]\d{0,9}$/.test(query.pipelineId) || !/^[1-9]\d{0,9}$/.test(query.runId)) throw new Error('Unsupported Azure DevOps pipeline identity.')
  // A selected project is a connection boundary even for manually constructed queries.
  if (client.project && GUID.test(client.project) && client.project.toLowerCase() !== query.scope.toLowerCase()) throw new Error('This run belongs to a different Azure DevOps project.')
  const path = `/${encodeURIComponent(client.project || query.scope)}/_apis/build/builds/${query.runId}`
  const rawBuild = await azure(client, path, new URLSearchParams(), signal)
  const selected = build(rawBuild, client, { scope: query.scope, definitionId: query.pipelineId })
  if (selected.run.id !== query.runId) throw invalid()
  const notices: string[] = []
  let value: unknown
  try { value = await azure(client, `${path}/timeline`, new URLSearchParams(), signal) }
  catch (error) {
    request.signal.throwIfAborted()
    if (!(error instanceof AzureRequestError) || error.status !== 404) throw error
    return { version: 1, kind: 'azure', pipelineId: query.pipelineId, runId: query.runId, stages: [], jobs: [], notices: ['Azure DevOps has not published a timeline for this run yet.'] }
  }
  if (!isRecord(value) || !Array.isArray(value.records)) throw invalid()
  const records = value.records.map(record).sort((left, right) => left.order - right.order)
  if (new Set(records.map(item => item.id)).size !== records.length) throw invalid()
  const byId = new Map(records.map(item => [item.id, item]))
  function ancestor(item: TimelineRecord, type: string): string | null {
    const visited = new Set<string>([item.id])
    let parentId = item.parentId
    while (parentId) {
      if (visited.has(parentId)) throw invalid()
      visited.add(parentId)
      const parent = byId.get(parentId)
      if (!parent) return null
      if (parent.type === type) return parent.id
      parentId = parent.parentId
    }
    return null
  }
  const stages: PipelineStage[] = records.filter(item => item.type === 'stage').map(({ id, name, status }) => ({ id, name, status }))
  const jobs: PipelineJob[] = records.filter(item => item.type === 'job').map(item => ({ id: item.id, name: item.name, status: item.status, stageId: ancestor(item, 'stage'), progress: item.progress, steps: records.filter(child => child.type === 'task' && ancestor(child, 'job') === item.id).map(({ id, name, status }) => ({ id, name, status })) }))
  if (!stages.length) notices.push('This run exposes job progress without stage records.')
  if (!jobs.length) notices.push('Azure DevOps has not published job progress for this run yet.')
  request.signal.throwIfAborted()
  return { version: 1, kind: 'azure', pipelineId: query.pipelineId, runId: query.runId, stages, jobs, notices }
}
