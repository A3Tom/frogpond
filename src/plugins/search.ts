import type { SearchItem, SearchResponse } from './sdk'

const invalid = () => new Error('This plugin returned unsupported search data. Update its package and try again.')
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown, limit: number, required = false): value is string => typeof value === 'string'
  && value.length <= limit && (!required || Boolean(value.trim())) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)

/** Detach and validate provider-owned snapshots before sharing them with a consumer. */
export function parseSearchResponse(value: unknown): SearchResponse {
  const response = Array.isArray(value) ? { items: value } : value
  if (!record(response) || !Array.isArray(response.items) || response.items.length > 10000
    || response.error !== undefined && !text(response.error, 4000, true)) throw invalid()
  const ids = new Set<string>()
  const items = response.items.map((item: unknown): SearchItem => {
    if (!record(item) || !text(item.id, 16384, true) || ids.has(item.id) || !text(item.title, 4096, true)
      || item.description !== undefined && !text(item.description, 8192)
      || item.keywords !== undefined && (!Array.isArray(item.keywords) || item.keywords.length > 100 || !item.keywords.every(keyword => text(keyword, 4096)))) throw invalid()
    let url: string | undefined
    if (item.url !== undefined) {
      if (!text(item.url, 4096, true)) throw invalid()
      let parsed: URL
      try { parsed = new URL(item.url) } catch { throw invalid() }
      if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) throw invalid()
      url = parsed.href
    }
    ids.add(item.id)
    return { id: item.id, title: item.title,
      ...(item.description !== undefined ? { description: item.description } : {}),
      ...(item.keywords !== undefined ? { keywords: [...item.keywords] as string[] } : {}),
      ...(url !== undefined ? { url } : {}),
    }
  })
  return { items, ...(response.error !== undefined ? { error: response.error } : {}) }
}

/** Cancellation releases the consumer even when an old package ignores its signal. */
export function untilAborted<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => { signal.removeEventListener('abort', abort); reject(signal.reason ?? new DOMException('Search cancelled.', 'AbortError')) }
    if (signal.aborted) { void pending.catch(() => {}); abort(); return }
    signal.addEventListener('abort', abort, { once: true })
    pending.then(value => {
      signal.removeEventListener('abort', abort)
      if (signal.aborted) abort()
      else resolve(value)
    }, error => { signal.removeEventListener('abort', abort); reject(error) })
  })
}
