import type { SourceInstance } from '../../../src/plugins/sdk'
import { isRecord, validateActivityQuery } from '../shared/activity'
import type { ActivityRepository, RepositoryActivity } from '../shared/activity'
import { github, tokenFor } from './client'
import { queryPipelines, configuredRepositories } from './pipelines'

const MAX_PAGES = 3
const PAGE_SIZE = 100
const LOGIN = /^[a-z\d](?:[a-z\d-]{0,38})$/i
const REPOSITORY_NAME = /^[a-z\d_.-]+\/[a-z\d_.-]+$/i

async function account(token: string, signal: AbortSignal): Promise<string> {
  const user = await github('/user', token, signal)
  if (!isRecord(user) || typeof user.login !== 'string' || !LOGIN.test(user.login)) throw new Error('GitHub returned an unsupported account response.')
  return user.login
}

function searchPage(value: unknown): { total: number; incomplete: boolean; items: unknown[] } {
  if (!isRecord(value) || !Number.isSafeInteger(value.total_count) || Number(value.total_count) < 0 || typeof value.incomplete_results !== 'boolean' || !Array.isArray(value.items)) throw new Error('GitHub returned an unsupported commit search response.')
  return { total: Number(value.total_count), incomplete: value.incomplete_results, items: value.items }
}

function repositoryFromCommit(value: unknown): ActivityRepository {
  if (!isRecord(value) || !isRecord(value.repository) || !isRecord(value.commit) || !isRecord(value.commit.author)) throw new Error('GitHub returned an unsupported commit entry.')
  const repository = value.repository
  const date = value.commit.author.date
  if (!Number.isSafeInteger(repository.id) || typeof repository.full_name !== 'string' || !REPOSITORY_NAME.test(repository.full_name) || typeof repository.name !== 'string' || !repository.name || typeof date !== 'string' || !Number.isFinite(Date.parse(date))) throw new Error('GitHub returned an unsupported repository entry.')
  const timestamp = new Date(date).toISOString()
  return {
    id: String(repository.id), name: repository.name, fullName: repository.full_name,
    remoteUrl: `https://github.com/${repository.full_name}`, localPath: null,
    lastActivityAt: timestamp, lastCommitAt: timestamp, branch: null, dirty: null,
  }
}

export function createSource(): SourceInstance {
  return {
    async connect(request) {
      configuredRepositories(request.config.pipelineRepositories)
      await account(tokenFor(request), request.signal)
    },
    async query(request) {
      if (request.capability === 'pipelines') return queryPipelines(request)
      validateActivityQuery(request.capability, request.params)
      const token = tokenFor(request)
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8_500)])
      const login = await account(token, signal)
      const repositories = new Map<string, ActivityRepository>()
      const notices = new Set(['GitHub activity shows your authored commits on default branches. It does not include unpushed work or other branches.'])
      let examined = 0
      let total = 0
      for (let page = 1; page <= MAX_PAGES; page++) {
        const parameters = new URLSearchParams({ q: `author:${login}`, sort: 'author-date', order: 'desc', per_page: String(PAGE_SIZE), page: String(page) })
        let result: ReturnType<typeof searchPage>
        try {
          result = searchPage(await github(`/search/commits?${parameters}`, token, signal))
        } catch (error) {
          request.signal.throwIfAborted()
          if (!examined) throw error
          notices.add('GitHub could not finish the search. Showing the commits already received; refresh to try again.')
          break
        }
        total = result.total
        if (result.incomplete) notices.add('GitHub marked these search results as incomplete. Refresh to try again.')
        for (const item of result.items) {
          const repository = repositoryFromCommit(item)
          const previous = repositories.get(repository.id)
          if (!previous || Date.parse(repository.lastActivityAt!) > Date.parse(previous.lastActivityAt!)) repositories.set(repository.id, repository)
        }
        examined += result.items.length
        if (result.items.length < PAGE_SIZE || examined >= total) break
      }
      request.signal.throwIfAborted()
      if (total > examined) notices.add(`Showing repositories found in ${examined} of ${total.toLocaleString('en-US')} matching commits. Older repositories may be omitted.`)
      const result: RepositoryActivity = {
        version: 1, kind: 'github', scannedAt: new Date().toISOString(), notices: [...notices],
        repositories: [...repositories.values()].sort((left, right) => Date.parse(right.lastActivityAt!) - Date.parse(left.lastActivityAt!)),
      }
      return result
    },
  }
}
