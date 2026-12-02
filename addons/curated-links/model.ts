export type LinkItem = { id: string; url: string; name: string; listId: string | null }
export type LinkList = { id: string; name: string; parentId: string | null; collapsed: boolean }
export type LinkCollection = { version: 4; links: LinkItem[]; lists: LinkList[]; favouriteIds: string[]; entryOrder: string[]; openInNewTab: boolean }
export type MoveEntry = { kind: 'link' | 'list'; id: string }
export type EntryPlacement = { id: string; position: 'before' | 'after' }

const unsupported = 'Your saved links use an unsupported format. Your data has been retained.'
const controls = /[\u0000-\u001f\u007f\u2028\u2029]/
const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 120 && value === value.trim() && !controls.test(value)
const name = (value: unknown, required: boolean): value is string => typeof value === 'string' && value.length <= 100 && value === value.trim() && (!required || Boolean(value)) && !controls.test(value)

export const emptyCollection = (): LinkCollection => ({ version: 4, links: [], lists: [], favouriteIds: [], entryOrder: [], openInNewTab: true })

/** URLs are navigation targets only; do not allow executable schemes or embedded credentials. */
export function normalizeUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 4096 || controls.test(trimmed) || /\s/.test(trimmed) || /^[./\\?#]/.test(trimmed)) {
    throw new Error('Enter a valid web address, up to 4096 characters. HTTPS is added automatically.')
  }
  const explicitHttp = /^https?:\/\/[^/\\]/i.test(trimmed)
  // A host's numeric port is not a URI scheme (for example localhost:3000).
  const hostPort = /^(?:localhost|[^:/?#\s]+\.[^:/?#\s]+):\d+(?:[/?#]|$)/i.test(trimmed)
  if (!explicitHttp && /^[a-z][a-z\d+.-]*:/i.test(trimmed) && !hostPort) {
    throw new Error('Use an HTTP or HTTPS address. HTTPS is added when the prefix is omitted.')
  }
  let parsed: URL
  try { parsed = new URL(explicitHttp ? trimmed : `https://${trimmed}`) } catch { throw new Error('Enter a valid HTTP or HTTPS address.') }
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error('Use an HTTP or HTTPS address without an embedded username or password.')
  }
  if (parsed.href.length > 4096) throw new Error('Use an address up to 4096 characters.')
  return parsed.href
}

/** Read only understood payloads and detach every returned record from storage. */
export function readCollection(value: unknown): LinkCollection {
  if (!record(value) || value.version !== 1 && value.version !== 2 && value.version !== 3 && value.version !== 4 || !Array.isArray(value.links) || !Array.isArray(value.lists)) throw new Error(unsupported)
  // Existing collections keep the original new-tab behaviour until changed explicitly.
  let openInNewTab = true
  if (value.version === 4) {
    if (typeof value.openInNewTab !== 'boolean') throw new Error(unsupported)
    openInNewTab = value.openInNewTab
  }
  const identities = new Set<string>()
  const lists = value.lists.map((item: unknown): LinkList => {
    if (!record(item) || !id(item.id) || identities.has(item.id) || !name(item.name, true) ||
      item.parentId !== null && !id(item.parentId) || typeof item.collapsed !== 'boolean') throw new Error(unsupported)
    identities.add(item.id)
    return { id: item.id, name: item.name, parentId: item.parentId, collapsed: item.collapsed }
  })
  const byId = new Map(lists.map(item => [item.id, item]))
  for (const item of lists) {
    if (item.parentId !== null && !byId.has(item.parentId)) throw new Error(unsupported)
  }
  // Iterative traversal keeps unusually deep, valid hierarchies from exhausting the stack.
  const complete = new Set<string>()
  for (const item of lists) {
    const path = new Set<string>()
    let current: LinkList | undefined = item
    while (current && !complete.has(current.id)) {
      if (path.has(current.id)) throw new Error(unsupported)
      path.add(current.id)
      current = current.parentId === null ? undefined : byId.get(current.parentId)
    }
    for (const key of path) complete.add(key)
  }
  const links = value.links.map((item: unknown): LinkItem => {
    if (!record(item) || !id(item.id) || identities.has(item.id) || !name(item.name, false) ||
      typeof item.url !== 'string' || item.listId !== null && (!id(item.listId) || !byId.has(item.listId))) throw new Error(unsupported)
    let url: string
    try { url = normalizeUrl(item.url) } catch { throw new Error(unsupported) }
    identities.add(item.id)
    return { id: item.id, url, name: item.name, listId: item.listId }
  })
  // Version 1 had no favourites. Migrate only this known format, without writing during reads.
  let favouriteIds: string[] = []
  if (value.version !== 1) {
    if (!Array.isArray(value.favouriteIds)) throw new Error(unsupported)
    const linkIds = new Set(links.map(item => item.id))
    const seen = new Set<string>()
    favouriteIds = value.favouriteIds.map((key: unknown) => {
      if (!id(key) || !linkIds.has(key) || seen.has(key)) throw new Error(unsupported)
      seen.add(key)
      return key
    })
  }
  // Earlier versions rendered links before lists within each parent. Preserve that
  // display order while introducing one shared order for both kinds of entry.
  let entryOrder = [...links.map(item => item.id), ...lists.map(item => item.id)]
  if (value.version === 3 || value.version === 4) {
    if (!Array.isArray(value.entryOrder) || value.entryOrder.length !== identities.size) throw new Error(unsupported)
    const seen = new Set<string>()
    entryOrder = value.entryOrder.map((key: unknown) => {
      if (!id(key) || !identities.has(key) || seen.has(key)) throw new Error(unsupported)
      seen.add(key)
      return key
    })
  }
  return { version: 4, links, lists, favouriteIds, entryOrder, openInNewTab }
}

/** The validated collection has one order shared by links and lists in every parent. */
export function orderedEntries(collection: LinkCollection, parentId: string | null): MoveEntry[] {
  const entries = new Map<string, MoveEntry>()
  for (const link of collection.links) {
    if (link.listId === parentId) entries.set(link.id, { kind: 'link', id: link.id })
  }
  for (const list of collection.lists) {
    if (list.parentId === parentId) entries.set(list.id, { kind: 'list', id: list.id })
  }
  return collection.entryOrder.flatMap(key => {
    const entry = entries.get(key)
    return entry ? [entry] : []
  })
}

/** Parent choices in visual hierarchy order; a moved list cannot target its own subtree. */
export function listChoices(collection: LinkCollection, excludedId?: string): { id: string; label: string }[] {
  const saved = readCollection(collection)
  const children = new Map<string | null, LinkList[]>()
  const byId = new Map(saved.lists.map(item => [item.id, item]))
  for (const key of saved.entryOrder) {
    const item = byId.get(key)
    if (!item) continue
    const siblings = children.get(item.parentId) ?? []
    siblings.push(item)
    children.set(item.parentId, siblings)
  }
  const choices: { id: string; label: string }[] = []
  const pending = (children.get(null) ?? []).map(item => ({ item, parent: '' })).reverse()
  while (pending.length) {
    const { item, parent } = pending.pop()!
    if (item.id === excludedId) continue
    const label = parent ? `${parent} / ${item.name}` : item.name
    choices.push({ id: item.id, label })
    for (const child of [...(children.get(item.id) ?? [])].reverse()) pending.push({ item: child, parent: label })
  }
  return choices
}

export function saveLink(collection: LinkCollection, link: LinkItem): LinkCollection {
  const saved = readCollection(collection)
  if (saved.lists.some(item => item.id === link.id)) throw new Error('This identity already belongs to a list.')
  if (link.listId !== null && !saved.lists.some(item => item.id === link.listId)) throw new Error('Choose an existing list or Quick links.')
  const next = { ...link, name: link.name.trim(), url: normalizeUrl(link.url) }
  if (!name(next.name, false)) throw new Error('Use a display name on one line, up to 100 characters.')
  const existing = saved.links.find(item => item.id === next.id)
  return readCollection({
    ...saved,
    links: existing ? saved.links.map(item => item.id === next.id ? next : item) : [...saved.links, next],
    entryOrder: existing && existing.listId === next.listId ? saved.entryOrder : [...saved.entryOrder.filter(key => key !== next.id), next.id],
  })
}

export function saveList(collection: LinkCollection, list: LinkList): LinkCollection {
  const saved = readCollection(collection)
  const next = { ...list, name: list.name.trim() }
  if (!name(next.name, true)) throw new Error('Give the list a name on one line, up to 100 characters.')
  if (saved.links.some(item => item.id === next.id)) throw new Error('This identity already belongs to a link.')
  if (next.parentId === next.id) throw new Error('A list cannot be moved into itself or one of its nested lists.')
  if (next.parentId !== null) {
    if (!saved.lists.some(item => item.id === next.parentId)) throw new Error('Choose an existing parent list or the top level.')
    if (!listChoices(saved, next.id).some(item => item.id === next.parentId)) {
      throw new Error('A list cannot be moved into itself or one of its nested lists.')
    }
  }
  const existing = saved.lists.find(item => item.id === next.id)
  return readCollection({
    ...saved,
    lists: existing ? saved.lists.map(item => item.id === next.id ? next : item) : [...saved.lists, next],
    entryOrder: existing && existing.parentId === next.parentId ? saved.entryOrder : [...saved.entryOrder.filter(key => key !== next.id), next.id],
  })
}

/** Move the latest entry, retaining its content and subtree. Null places it last. */
export function moveEntry(collection: LinkCollection, entry: MoveEntry, parentId: string | null, placement?: EntryPlacement | null): LinkCollection {
  const saved = readCollection(collection)
  const source = entry.kind === 'link'
    ? saved.links.find(item => item.id === entry.id)
    : saved.lists.find(item => item.id === entry.id)
  if (!source) throw new Error(`This ${entry.kind} was removed in another tab. Choose another entry to move.`)
  if (parentId !== null && !saved.lists.some(item => item.id === parentId)) {
    throw new Error('The destination list was removed in another tab. Choose another list.')
  }
  const sameParent = ('listId' in source ? source.listId : source.parentId) === parentId
  if (placement) {
    const anchor = saved.links.find(item => item.id === placement.id) ?? saved.lists.find(item => item.id === placement.id)
    if (!anchor) throw new Error('The destination entry was removed in another tab. Choose another position.')
    if (('listId' in anchor ? anchor.listId : anchor.parentId) !== parentId) {
      throw new Error('The destination entry was moved in another tab. Choose another position.')
    }
    if (placement.id === entry.id) return collection
  }
  if (sameParent && placement === undefined) return collection
  if (sameParent) {
    const previous = orderedEntries(saved, parentId).map(item => item.id)
    const next = previous.filter(key => key !== entry.id)
    const index = placement ? next.indexOf(placement.id) + (placement.position === 'after' ? 1 : 0) : next.length
    next.splice(index, 0, entry.id)
    if (previous.every((key, order) => key === next[order])) return collection
  }
  const moved = 'listId' in source
    ? saveLink(saved, { ...source, listId: parentId })
    : saveList(saved, { ...source, parentId })
  const entryOrder = moved.entryOrder.filter(key => key !== entry.id)
  const index = placement ? entryOrder.indexOf(placement.id) + (placement.position === 'after' ? 1 : 0) : entryOrder.length
  entryOrder.splice(index, 0, entry.id)
  return { ...moved, entryOrder, lists: moved.lists.map(item => item.id === parentId ? { ...item, collapsed: false } : item) }
}

export function removeLink(collection: LinkCollection, linkId: string): LinkCollection {
  const saved = readCollection(collection)
  return { ...saved, links: saved.links.filter(item => item.id !== linkId), favouriteIds: saved.favouriteIds.filter(key => key !== linkId), entryOrder: saved.entryOrder.filter(key => key !== linkId) }
}

/** Favourites reference links in their existing lists; their array supplies the independent display order. */
export function setFavourite(collection: LinkCollection, linkId: string, favourite: boolean): LinkCollection {
  const saved = readCollection(collection)
  if (!saved.links.some(item => item.id === linkId)) throw new Error('This link was removed in another tab. Choose another link.')
  if (saved.favouriteIds.includes(linkId) === favourite) return collection
  return {
    ...saved,
    favouriteIds: favourite ? [...saved.favouriteIds, linkId] : saved.favouriteIds.filter(key => key !== linkId),
  }
}

/** Place a favourite before another favourite, or at the end when beforeId is null. */
export function reorderFavourite(collection: LinkCollection, linkId: string, beforeId: string | null): LinkCollection {
  const saved = readCollection(collection)
  if (!saved.favouriteIds.includes(linkId)) throw new Error('This favourite was removed in another tab. Choose another favourite.')
  if (beforeId !== null && !saved.favouriteIds.includes(beforeId)) {
    throw new Error('The destination favourite was removed in another tab. Choose another favourite.')
  }
  if (beforeId === linkId) return collection
  const favouriteIds = saved.favouriteIds.filter(key => key !== linkId)
  const index = beforeId === null ? favouriteIds.length : favouriteIds.indexOf(beforeId)
  favouriteIds.splice(index, 0, linkId)
  if (favouriteIds.every((key, order) => key === saved.favouriteIds[order])) return collection
  return { ...saved, favouriteIds }
}

/** Deleting a list promotes its contents one level instead of discarding saved links. */
export function removeList(collection: LinkCollection, listId: string): LinkCollection {
  const saved = readCollection(collection)
  const removed = saved.lists.find(item => item.id === listId)
  if (!removed) return saved
  const promoted = orderedEntries(saved, listId).map(item => item.id)
  const promotedIds = new Set(promoted)
  return readCollection({
    ...saved,
    lists: saved.lists.filter(item => item.id !== listId).map(item => item.parentId === listId ? { ...item, parentId: removed.parentId } : item),
    links: saved.links.map(item => item.listId === listId ? { ...item, listId: removed.parentId } : item),
    entryOrder: saved.entryOrder.flatMap(key => key === listId ? promoted : promotedIds.has(key) ? [] : [key]),
  })
}
