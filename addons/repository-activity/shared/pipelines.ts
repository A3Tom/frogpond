import { isRecord } from './activity'

export const pipelineSourceKinds = { 'github.repositories': 'github', 'azure.devops': 'azure' } as const
export type PipelineSourceId = keyof typeof pipelineSourceKinds
export type PipelineKind = typeof pipelineSourceKinds[PipelineSourceId]
export type PipelineStatus = 'queued' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'partial' | 'cancelled' | 'skipped' | 'unknown'
export type PipelineStep = { id: string; name: string; status: PipelineStatus }
export type PipelineJob = PipelineStep & { stageId: string | null; progress: number | null; steps: PipelineStep[] }
export type PipelineStage = PipelineStep
export type PipelineRun = {
  id: string; name: string; url: string; status: PipelineStatus; branch: string | null
  startedAt: string | null; finishedAt: string | null; updatedAt: string | null
}
export type Pipeline = {
  /** Stable identity within a connection; providerId is the service's workflow/definition ID. */
  id: string; providerId: string; scope: string; name: string; group: string; url: string; runs: PipelineRun[]
}
export type PipelineCatalog = { version: 1; kind: PipelineKind; scannedAt: string; notices: string[]; pipelines: Pipeline[] }
export type PipelineDetails = { version: 1; kind: PipelineKind; pipelineId: string; runId: string; stages: PipelineStage[]; jobs: PipelineJob[]; notices: string[] }
export type PipelineQuery = { kind: 'catalog' } | { kind: 'run'; scope: string; pipelineId: string; runId: string }

export function isPipelineSourceId(value: unknown): value is PipelineSourceId {
  return typeof value === 'string' && Object.hasOwn(pipelineSourceKinds, value)
}
export function validatePipelineQuery(capability: string, value: unknown): PipelineQuery {
  if (capability !== 'pipelines' || !isRecord(value)) throw new Error('Unsupported pipelines query.')
  if (value.kind === 'catalog' && Object.keys(value).length === 1) return { kind: 'catalog' }
  if (value.kind === 'run' && Object.keys(value).length === 4 && text(value.scope) && identity(value.pipelineId) && identity(value.runId)) {
    return { kind: 'run', scope: value.scope, pipelineId: value.pipelineId, runId: value.runId }
  }
  throw new Error('Unsupported pipelines query.')
}
function text(value: unknown): value is string { return typeof value === 'string' && value.length > 0 && value.length <= 2048 && !/[\u0000-\u001f\u007f]/.test(value) }
function identity(value: unknown): value is string { return typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value)) }
function timestamp(value: unknown): value is string | null { return value === null || typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value)) }
const statuses: readonly string[] = ['queued', 'running', 'waiting', 'succeeded', 'failed', 'partial', 'cancelled', 'skipped', 'unknown']
function status(value: unknown): value is PipelineStatus { return typeof value === 'string' && statuses.includes(value) }
function step(value: unknown): value is PipelineStep { return isRecord(value) && text(value.id) && text(value.name) && status(value.status) }
function job(value: unknown): value is PipelineJob {
  return isRecord(value) && (value.stageId === null || text(value.stageId)) &&
    (value.progress === null || typeof value.progress === 'number' && Number.isFinite(value.progress) && value.progress >= 0 && value.progress <= 100) &&
    Array.isArray(value.steps) && value.steps.every(step) && unique(value.steps) && step(value)
}
function unique(values: { id: string }[]): boolean { return new Set(values.map(value => value.id)).size === values.length }
function notices(value: unknown): value is string[] { return Array.isArray(value) && value.every(text) }
function url(value: unknown, kind: PipelineKind): value is string {
  if (!text(value)) return false
  try {
    const parsed = new URL(value)
    return parsed.origin === (kind === 'github' ? 'https://github.com' : 'https://dev.azure.com') && !parsed.username && !parsed.password
  } catch { return false }
}
function run(value: unknown, kind: PipelineKind): value is PipelineRun {
  return isRecord(value) && identity(value.id) && text(value.name) && url(value.url, kind) && status(value.status) && (value.branch === null || text(value.branch)) && timestamp(value.startedAt) && timestamp(value.finishedAt) && timestamp(value.updatedAt)
}
export function isPipeline(value: unknown, kind: PipelineKind): value is Pipeline {
  return isRecord(value) && text(value.id) && identity(value.providerId) && text(value.scope) && text(value.name) && text(value.group) && url(value.url, kind) && Array.isArray(value.runs) && value.runs.every(item => run(item, kind)) && unique(value.runs)
}
export function parsePipelineCatalog(value: unknown): PipelineCatalog {
  if (!isRecord(value) || value.version !== 1 || (value.kind !== 'github' && value.kind !== 'azure') || !timestamp(value.scannedAt) || value.scannedAt === null || !notices(value.notices) || !Array.isArray(value.pipelines) || !value.pipelines.every(item => isPipeline(item, value.kind as PipelineKind)) || !unique(value.pipelines)) throw new Error('Unsupported pipeline catalog format.')
  return value as unknown as PipelineCatalog
}
export function parsePipelineDetails(value: unknown): PipelineDetails {
  if (!isRecord(value) || value.version !== 1 || (value.kind !== 'github' && value.kind !== 'azure') || !identity(value.pipelineId) || !identity(value.runId) || !notices(value.notices) || !Array.isArray(value.stages) || !value.stages.every(step) || !unique(value.stages) || !Array.isArray(value.jobs) || !value.jobs.every(job) || !unique(value.jobs)) throw new Error('Unsupported pipeline progress format.')
  return value as unknown as PipelineDetails
}
export function isActiveStatus(status: PipelineStatus): boolean { return status === 'running' || status === 'queued' || status === 'waiting' }
export function isFinishedStatus(status: PipelineStatus): boolean { return ['succeeded', 'failed', 'partial', 'cancelled', 'skipped'].includes(status) }
