import type { Json, PluginContext, SearchItem, SearchResponse, SearchRequest } from '../../src/plugins/sdk'
import { readPageDetails } from './browser'
import { emptyCollection, listChoices, readCollection } from './model'
import type { LinkItem } from './model'

/** Search exports the same saved links as the views, without migrating storage on a read. */
export async function searchLinks(context: PluginContext, request: SearchRequest): Promise<SearchResponse> {
  const signal = AbortSignal.any([context.signal, request.signal])
  signal.throwIfAborted()
  const collection = readCollection(context.storage.read<Json>(emptyCollection()))
  const paths = new Map(listChoices(collection).map(list => [list.id, list.label]))
  const searchItem = (link: LinkItem, pageTitle = ''): SearchItem => {
    const path = link.listId === null ? 'Quick links' : paths.get(link.listId)!
    return {
      id: link.id,
      title: (link.name || pageTitle || link.url).slice(0, 4096),
      description: `${path} · ${link.url}`.slice(0, 8192),
      keywords: [link.url, path, ...(pageTitle ? [pageTitle] : [])].map(value => value.slice(0, 4096)),
      url: link.url,
    }
  }
  // Saved links are immediately useful; browser history only enriches their titles.
  request.onUpdate?.({ items: collection.links.map(link => searchItem(link)) })
  signal.throwIfAborted()
  const details = new Map<string, Promise<string>>()
  let detailsFailed = false
  for (const link of collection.links) {
    if (details.has(link.url)) continue
    details.set(link.url, readPageDetails(link.url, signal).then(value => value.title, () => {
      signal.throwIfAborted()
      detailsFailed = true
      return ''
    }))
  }
  const items = await Promise.all(collection.links.map(async link => {
    const pageTitle = await details.get(link.url)!
    return searchItem(link, pageTitle)
  }))
  signal.throwIfAborted()
  return { items, ...(detailsFailed ? { error: 'Some browser page titles could not be read. Saved names and addresses are still searchable.' } : {}) }
}
