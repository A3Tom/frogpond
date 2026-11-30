import type { SourceRequest } from '../../../src/plugins/sdk'

const ORGANIZATION = /^[a-z\d](?:[a-z\d-]{0,48}[a-z\d])?$/i

export interface AzureSetup {
  organization: string
  project: string
  authorization: string
}

export class AzureRequestError extends Error {
  constructor(message: string, readonly status?: number) { super(message) }
}

/** Shared connection setup for this source's present and future capabilities. */
export function setup(request: SourceRequest): AzureSetup {
  let organization = request.config.organization?.trim() ?? ''
  if (!ORGANIZATION.test(organization)) {
    try {
      const url = new URL(organization)
      const match = /^\/([a-z\d-]+)\/?$/i.exec(url.pathname)
      if (url.origin !== 'https://dev.azure.com' || url.username || url.password || url.search || url.hash || !match) throw new Error()
      organization = match[1]!
    } catch {
      throw new Error('Enter an Azure DevOps organization name or https://dev.azure.com/organization in Customize. Azure DevOps Server and custom hosts are not supported.')
    }
  }
  if (!ORGANIZATION.test(organization)) throw new Error('Enter a valid Azure DevOps organization name in Customize.')
  const project = request.config.project?.trim() ?? ''
  if (project.length > 256 || /[\u0000-\u001f\u007f/\\]/.test(project) || project === '.' || project === '..') throw new Error('Enter a project name or ID, rather than a URL, in Customize.')
  const token = request.credentials.token?.trim()
  if (!token || token.length > 1024 || !/^[\x21-\x7e]+$/.test(token)) throw new Error('Enter a valid Azure DevOps personal access token in Customize.')
  return { organization, project, authorization: `Basic ${btoa(`:${token}`)}` }
}

/** Never follow API-provided links, redirects, or include provider error bodies. */
export async function azure(client: AzureSetup, path: string, parameters: URLSearchParams, signal: AbortSignal, onHeaders?: (headers: Headers) => void): Promise<unknown> {
  signal.throwIfAborted()
  parameters.set('api-version', '7.1')
  let response: Response
  try {
    response = await fetch(`https://dev.azure.com/${encodeURIComponent(client.organization)}${path}?${parameters}`, {
      signal,
      headers: { Accept: 'application/json', Authorization: client.authorization },
      credentials: 'omit',
      redirect: 'error',
    })
  } catch {
    signal.throwIfAborted()
    throw new AzureRequestError('Azure DevOps could not be reached. Check your connection and Frogpond’s dev.azure.com host permission.')
  }
  signal.throwIfAborted()
  if (!response.ok) {
    if (response.status === 401) throw new AzureRequestError('Azure DevOps rejected this token. Update the connection in Customize.', 401)
    if (response.status === 403) throw new AzureRequestError('Azure DevOps denied access. Check Code: Read for repositories, Build: Read for pipelines, project access, and organization policies.', 403)
    if (response.status === 404) throw new AzureRequestError('Azure DevOps could not find this organization, project, or item. Check its name and your access.', 404)
    if (response.status === 429) throw new AzureRequestError('Azure DevOps’s request limit was reached. Wait a little, then refresh.', 429)
    throw new AzureRequestError(`Azure DevOps could not complete the request (HTTP ${response.status}).`, response.status)
  }
  onHeaders?.(response.headers)
  try {
    const value: unknown = await response.json()
    signal.throwIfAborted()
    return value
  } catch {
    signal.throwIfAborted()
    throw new AzureRequestError('Azure DevOps returned an unreadable response. Try refreshing.')
  }
}
