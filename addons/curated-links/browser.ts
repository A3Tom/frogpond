/** Browser history is consulted only for links the user has explicitly saved. */
export interface PageDetails { title: string; faviconUrl: string | null }
export type PageDetailsAccess = 'available' | 'disabled' | 'unavailable'

interface Permissions {
  contains(details: { permissions: string[] }): Promise<unknown>
  request(details: { permissions: string[] }): Promise<unknown>
}
interface History {
  getVisits(details: { url: string }): Promise<unknown>
  search(query: { text: string; startTime: number; maxResults: number }): Promise<unknown>
}
interface Runtime { getURL(path: string): string }

const permissions = ['history', 'favicon']
const emptyDetails = (): PageDetails => ({ title: '', faviconUrl: null })
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function browserParts() {
  const chrome: unknown = (globalThis as { chrome?: unknown }).chrome
  if (!record(chrome)) return null
  return chrome
}

function permissionApi(): Permissions | null {
  const value = browserParts()?.permissions
  if (!record(value) || typeof value.contains !== 'function' || typeof value.request !== 'function') return null
  return value as unknown as Permissions
}

function detailApis(): { history: History; runtime: Runtime } | null {
  const chrome = browserParts()
  const history = chrome?.history
  const runtime = chrome?.runtime
  if (!record(history) || typeof history.getVisits !== 'function' || typeof history.search !== 'function' ||
      !record(runtime) || typeof runtime.getURL !== 'function') return null
  return { history: history as unknown as History, runtime: runtime as unknown as Runtime }
}

export async function pageDetailsAccess(): Promise<PageDetailsAccess> {
  const api = permissionApi()
  if (!api) return 'unavailable'
  try {
    const granted = await api.contains({ permissions: [...permissions] })
    if (granted === false) return 'disabled'
    return granted === true && detailApis() ? 'available' : 'unavailable'
  } catch {
    return 'unavailable'
  }
}

export async function requestPageDetailsAccess(): Promise<boolean> {
  const api = permissionApi()
  if (!api) return false
  try {
    // Start the request before any await so the browser retains the click gesture.
    const request = api.request({ permissions: [...permissions] })
    return await request === true
  } catch {
    return false
  }
}

function canonicalUrl(value: string): string | null {
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    // URL canonicalizes hosts/default ports. Keep path, query and fragment identity:
    // hash routes can represent different pages and must not borrow another title.
    return url.href
  } catch {
    return null
  }
}

function cancellation(): DOMException {
  return new DOMException('Browser page details request cancelled.', 'AbortError')
}

function active<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  // Chrome history requests cannot be cancelled; stop delivery and remove our
  // listener immediately on abort while consuming any eventual API rejection.
  return new Promise((resolve, reject) => {
    const abort = () => reject(cancellation())
    signal.addEventListener('abort', abort, { once: true })
    pending.then(value => {
      signal.removeEventListener('abort', abort)
      if (signal.aborted) reject(cancellation())
      else resolve(value)
    }, error => {
      signal.removeEventListener('abort', abort)
      reject(signal.aborted ? cancellation() : error)
    })
    if (signal.aborted) {
      signal.removeEventListener('abort', abort)
      abort()
    }
  })
}

export async function readPageDetails(value: string, signal: AbortSignal): Promise<PageDetails> {
  if (signal.aborted) throw cancellation()
  const url = canonicalUrl(value)
  if (!url) return emptyDetails()
  const access = await active(pageDetailsAccess(), signal)
  if (access !== 'available') return emptyDetails()
  const api = detailApis()
  if (!api) return emptyDetails()
  try {
    const visits = await active(api.history.getVisits({ url }), signal)
    if (!Array.isArray(visits)) throw new Error('Invalid history response')
    if (!visits.some(visit => record(visit) && typeof visit.visitId === 'string')) return emptyDetails()

    // Search is fuzzy; even a same-host result must not supply another page's title.
    // The exact visit lookup above remains authoritative when search is truncated.
    const results = await active(api.history.search({ text: url, startTime: 0, maxResults: 1_000 }), signal)
    if (!Array.isArray(results)) throw new Error('Invalid history response')
    const page = results.find(item => record(item) && typeof item.url === 'string' && canonicalUrl(item.url) === url)
    const title = record(page) && typeof page.title === 'string' ? page.title.trim() : ''
    const favicon = new URL(api.runtime.getURL('/_favicon/'))
    // Never let an unexpected runtime implementation create a remote image URL.
    if (favicon.protocol !== 'chrome-extension:' || !favicon.hostname || favicon.pathname !== '/_favicon/') {
      throw new Error('Invalid favicon URL')
    }
    favicon.searchParams.set('pageUrl', url)
    favicon.searchParams.set('size', '32')
    if (signal.aborted) throw cancellation()
    return { title, faviconUrl: favicon.href }
  } catch {
    if (signal.aborted) throw cancellation()
    // Browser/provider errors can contain URLs; keep the recoverable message fixed.
    throw new Error('Browser page details could not be read. Try refreshing the details.')
  }
}
