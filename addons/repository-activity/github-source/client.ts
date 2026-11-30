import type { SourceRequest } from '../../../src/plugins/sdk'

const API = 'https://api.github.com'

export class GitHubRequestError extends Error {
  constructor(message: string, readonly status?: number, readonly limited = false) { super(message) }
}

export function tokenFor(request: SourceRequest): string {
  const token = request.credentials.token?.trim()
  if (!token || /[\r\n]/.test(token)) throw new Error('Enter a valid GitHub personal access token in Customize.')
  return token
}

export async function github(path: string, token: string, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted()
  let response: Response
  try {
    response = await fetch(`${API}${path}`, {
      signal,
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
      credentials: 'omit',
      redirect: 'error',
    })
  } catch {
    signal.throwIfAborted()
    throw new GitHubRequestError('GitHub could not be reached. Check your connection and Frogpond’s GitHub host permission.')
  }
  signal.throwIfAborted()
  if (!response.ok) {
    if (response.status === 401) throw new GitHubRequestError('GitHub rejected this token. Update the connection in Customize.', 401)
    if (response.status === 429 || response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') throw new GitHubRequestError('GitHub’s request limit was reached. Wait a little, then refresh.', response.status, true)
    if (response.status === 403) throw new GitHubRequestError('GitHub denied access. Check the token’s repository permissions (including Actions: Read for pipelines) and any organization SSO requirements.', 403)
    if (response.status === 422) throw new GitHubRequestError('GitHub could not complete this query. Check the connection setup and try refreshing later.', 422)
    throw new GitHubRequestError(`GitHub could not complete the request (HTTP ${response.status}).`, response.status)
  }
  try {
    const value: unknown = await response.json()
    signal.throwIfAborted()
    return value
  } catch {
    signal.throwIfAborted()
    throw new GitHubRequestError('GitHub returned an unreadable response. Try refreshing.')
  }
}

