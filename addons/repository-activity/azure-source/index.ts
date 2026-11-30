import type { SourceInstance } from '../../../src/plugins/sdk'
import { isRecord, validateActivityQuery } from '../shared/activity'
import type { ActivityRepository, RepositoryActivity } from '../shared/activity'
import { azure, AzureRequestError, setup } from './client'
import type { AzureSetup } from './client'
import { validatePipelineQuery } from '../shared/pipelines'
import { pipelineCatalog, pipelineDetails } from './pipelines'

const GUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i
const MAX_REPOSITORIES = 200
const CONCURRENT_READS = 4
const QUERY_BUDGET_MS = 8_500

function list(value: unknown): unknown[] {
  if (!isRecord(value) || !Number.isSafeInteger(value.count) || Number(value.count) < 0 || !Array.isArray(value.value) || value.count !== value.value.length) throw new Error('Azure DevOps returned an unsupported list response.')
  return value.value
}

function name(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 1024 && !/[\u0000-\u001f\u007f/\\]/.test(value)
}

function repository(value: unknown, organization: string): ActivityRepository | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || !GUID.test(value.id) || !name(value.name) || !isRecord(value.project) || typeof value.project.id !== 'string' || !GUID.test(value.project.id) || !name(value.project.name)) throw new Error('Azure DevOps returned an unsupported repository entry.')
  if (value.isDisabled !== undefined && typeof value.isDisabled !== 'boolean') throw new Error('Azure DevOps returned an unsupported repository entry.')
  if (value.isDisabled) return undefined
  let branch: string | null = null
  if (value.defaultBranch !== undefined && value.defaultBranch !== null) {
    if (typeof value.defaultBranch !== 'string' || !value.defaultBranch.startsWith('refs/heads/') || value.defaultBranch.length <= 11 || value.defaultBranch.length > 1024 || /[\u0000-\u001f\u007f]/.test(value.defaultBranch)) throw new Error('Azure DevOps returned an unsupported default branch.')
    branch = value.defaultBranch.slice(11)
  }
  // IDs produce stable links without trusting remoteUrl or any API-provided host.
  return {
    id: value.id, name: value.name, fullName: `${organization}/${value.project.name}/${value.name}`,
    remoteUrl: `https://dev.azure.com/${encodeURIComponent(organization)}/${value.project.id}/_git/${value.id}`,
    localPath: null, branch, dirty: null, lastActivityAt: null, lastCommitAt: null,
  }
}

async function repositories(client: AzureSetup, signal: AbortSignal): Promise<ActivityRepository[]> {
  const path = `${client.project ? `/${encodeURIComponent(client.project)}` : ''}/_apis/git/repositories`
  const values = list(await azure(client, path, new URLSearchParams(), signal))
  const result = values.flatMap(value => {
    const item = repository(value, client.organization)
    return item ? [item] : []
  })
  if (new Set(result.map(item => item.id)).size !== result.length) throw new Error('Azure DevOps returned duplicate repository identities.')
  return result
}

async function lastCommit(client: AzureSetup, item: ActivityRepository, signal: AbortSignal): Promise<string | null> {
  const params = new URLSearchParams({
    '$top': '1',
    'searchCriteria.itemVersion.version': item.branch!,
    'searchCriteria.itemVersion.versionType': 'branch',
  })
  // Repository GUIDs are unique across projects; the project path is optional.
  const commits = list(await azure(client, `/_apis/git/repositories/${item.id}/commits`, params, signal))
  if (commits.length === 0) return null
  const commit = commits[0]
  if (commits.length > 1 || !isRecord(commit) || typeof commit.commitId !== 'string' || !/^[a-f\d]{40}$/i.test(commit.commitId) || !isRecord(commit.committer) || typeof commit.committer.date !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(commit.committer.date) || !Number.isFinite(Date.parse(commit.committer.date))) throw new Error('Azure DevOps returned an unsupported commit entry.')
  return new Date(commit.committer.date).toISOString()
}

export function createSource(): SourceInstance {
  return {
    async connect(request) {
      const client = setup(request)
      try { await repositories(client, request.signal) }
      catch (error) {
        if (!(error instanceof AzureRequestError) || error.status !== 403) throw error
        // A pipelines-only token need not have Code access; old repository-only
        // tokens still validate through the original repository request.
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(QUERY_BUDGET_MS)])
        try { await pipelineCatalog(client, signal, request.signal) }
        catch (pipelineError) {
          request.signal.throwIfAborted()
          const detail = pipelineError instanceof Error ? pipelineError.message : 'Check project access in Customize.'
          throw new Error(`Azure DevOps could not validate access. Repositories need Code: Read; pipelines need Build: Read. ${detail}`)
        }
      }
    },
    async query(request) {
      if (request.capability === 'pipelines') {
        const query = validatePipelineQuery(request.capability, request.params)
        const client = setup(request)
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(QUERY_BUDGET_MS)])
        return query.kind === 'catalog' ? pipelineCatalog(client, signal, request.signal) : pipelineDetails(client, query, request, signal)
      }
      validateActivityQuery(request.capability, request.params)
      const client = setup(request)
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(QUERY_BUDGET_MS)])
      const available = await repositories(client, signal)
      const items = available.slice(0, MAX_REPOSITORIES)
      const notices = new Set(['Azure DevOps activity shows the latest default-branch commit by any author. It does not include unpushed work or other branches.'])
      if (available.length > items.length) notices.add(`Showing ${items.length} of ${available.length} accessible repositories. Select a project in the connection to narrow the list.`)
      const pending = items.filter(item => item.branch !== null)
      let next = 0
      let completed = 0
      let stopped = false
      let accessFailure: AzureRequestError | undefined
      await Promise.all(Array.from({ length: Math.min(CONCURRENT_READS, pending.length) }, async () => {
        while (!signal.aborted && !stopped) {
          const item = pending[next++]
          if (!item) return
          try {
            const timestamp = await lastCommit(client, item, signal)
            item.lastActivityAt = timestamp
            item.lastCommitAt = timestamp
            completed++
          } catch (error) {
            if (signal.aborted) return
            if (error instanceof AzureRequestError && [401, 403, 429].includes(error.status ?? 0)) {
              // A forbidden repository can coexist with other accessible projects.
              if (error.status !== 403) stopped = true
              // Authentication failure takes precedence over a concurrent lesser failure.
              if (!accessFailure || error.status === 401) accessFailure = error
              notices.add(error.message)
            }
          }
        }
      }))
      request.signal.throwIfAborted()
      // Let the broker retain usable stale data when authentication fails, or
      // access/rate limits prevent every activity read. Mixed results stay useful.
      if (accessFailure && (accessFailure.status === 401 || completed === 0)) throw accessFailure
      if (completed < pending.length) notices.add(`Activity could not be read for ${pending.length - completed} repositories within the request or access limits. They remain listed without an activity time; refresh to try again.`)
      const result: RepositoryActivity = {
        version: 1, kind: 'azure', scannedAt: new Date().toISOString(), notices: [...notices],
        repositories: items.sort((left, right) => (Date.parse(right.lastActivityAt ?? '') || 0) - (Date.parse(left.lastActivityAt ?? '') || 0) || left.fullName.localeCompare(right.fullName)),
      }
      return result
    },
  }
}
