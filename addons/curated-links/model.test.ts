import { describe, expect, it } from 'vitest'
import { emptyCollection, listChoices, moveEntry, normalizeUrl, orderedEntries, readCollection, removeLink, removeList, reorderFavourite, saveLink, saveList, setFavourite, type LinkCollection } from './model'

function collection(): LinkCollection {
  return {
    version: 4,
    openInNewTab: true,
    favouriteIds: [],
    entryOrder: ['quick', 'guide', 'reference', 'work', 'docs', 'vue', 'personal'],
    lists: [
      { id: 'work', name: 'Work', parentId: null, collapsed: false },
      { id: 'docs', name: 'Docs', parentId: 'work', collapsed: true },
      { id: 'vue', name: 'Vue', parentId: 'docs', collapsed: false },
      { id: 'personal', name: 'Personal', parentId: null, collapsed: false },
    ],
    links: [
      { id: 'quick', name: '', url: 'https://example.com/', listId: null },
      { id: 'guide', name: 'Guide', url: 'https://vuejs.org/guide/', listId: 'docs' },
      { id: 'reference', name: '', url: 'https://vuejs.org/api/', listId: 'vue' },
    ],
  }
}

describe('curated links collection', () => {
  it('reads detached records and preserves unnamed links and list state', () => {
    const saved = collection()
    const parsed = readCollection(saved)
    expect(parsed).toEqual(saved)
    parsed.links[0]!.name = 'Changed'
    parsed.lists[0]!.collapsed = true
    expect(saved.links[0]!.name).toBe('')
    expect(saved.lists[0]!.collapsed).toBe(false)
    expect(emptyCollection()).toEqual({ version: 4, links: [], lists: [], favouriteIds: [], entryOrder: [], openInNewTab: true })
  })

  it.each([
    null, [], { version: 3, links: [], lists: [] }, { version: 1, links: [] },
    { version: 2, links: [], lists: [] },
    { version: 1, links: [null], lists: [] },
    { version: 1, links: [], lists: [{ id: 'work', name: 'Work', parentId: null, collapsed: 'yes' }] },
  ])('retains unknown or malformed saved data without mutation', saved => {
    const before = JSON.stringify(saved)
    expect(() => readCollection(saved)).toThrow('Your data has been retained.')
    expect(JSON.stringify(saved)).toBe(before)
  })

  it('rejects duplicate identities across links and lists and missing parents', () => {
    const saved = collection()
    expect(() => readCollection({ ...saved, links: [...saved.links, saved.links[0]] })).toThrow('unsupported format')
    expect(() => readCollection({ ...saved, links: [{ ...saved.links[0], id: 'work' }] })).toThrow('unsupported format')
    expect(() => readCollection({ ...saved, links: [{ ...saved.links[0], listId: 'missing' }] })).toThrow('unsupported format')
    expect(() => readCollection({ ...saved, lists: [{ ...saved.lists[0], parentId: 'missing' }] })).toThrow('unsupported format')
  })

  it('rejects cycles, including a disconnected cycle', () => {
    const saved = collection()
    expect(() => readCollection({ ...saved, lists: saved.lists.map(item => item.id === 'work' ? { ...item, parentId: 'vue' } : item) })).toThrow('unsupported format')
    expect(() => readCollection({ version: 1, links: [], lists: [
      { id: 'one', name: 'One', parentId: 'two', collapsed: false },
      { id: 'two', name: 'Two', parentId: 'one', collapsed: false },
    ] })).toThrow('unsupported format')
  })

  it('offers ordered full paths and excludes a moved list and every descendant', () => {
    expect(listChoices(collection())).toEqual([
      { id: 'work', label: 'Work' }, { id: 'docs', label: 'Work / Docs' },
      { id: 'vue', label: 'Work / Docs / Vue' }, { id: 'personal', label: 'Personal' },
    ])
    expect(listChoices(collection(), 'docs')).toEqual([{ id: 'work', label: 'Work' }, { id: 'personal', label: 'Personal' }])
  })

  it('moves complete list hierarchies and rejects a move into their own subtree', () => {
    const saved = collection()
    const moved = saveList(saved, { ...saved.lists[1]!, parentId: 'personal', name: ' Documents ' })
    expect(listChoices(moved).map(item => item.label)).toEqual(['Work', 'Personal', 'Personal / Documents', 'Personal / Documents / Vue'])
    expect(moved.links).toEqual(saved.links)
    expect(saved.lists[1]!.parentId).toBe('work')
    expect(() => saveList(saved, { ...saved.lists[0]!, parentId: 'vue' })).toThrow('itself or one of its nested lists')
    expect(() => saveList(saved, { ...saved.lists[0]!, parentId: 'work' })).toThrow('itself or one of its nested lists')
    expect(() => saveList(saved, { ...saved.lists[0]!, parentId: 'missing' })).toThrow('existing parent')
  })

  it('promotes a deleted list’s immediate contents and retains deeper descendants', () => {
    const saved = collection()
    const removed = removeList(saved, 'docs')
    expect(removed.lists.map(item => item.id)).toEqual(['work', 'vue', 'personal'])
    expect(removed.lists.find(item => item.id === 'vue')!.parentId).toBe('work')
    expect(removed.links.find(item => item.id === 'guide')!.listId).toBe('work')
    expect(removed.links.find(item => item.id === 'reference')!.listId).toBe('vue')
    expect(removed.links).toHaveLength(3)
    const topLevelRemoved = removeList(saved, 'work')
    expect(topLevelRemoved.lists.find(item => item.id === 'docs')!.parentId).toBeNull()
    expect(saved).toEqual(collection())
  })

  it('adds, renames, moves, and removes links without requiring a custom name', () => {
    const saved = collection()
    const added = saveLink(saved, { id: 'new', name: '  ', url: ' HTTPS://Example.org ', listId: null })
    expect(added.links.at(-1)).toEqual({ id: 'new', name: '', url: 'https://example.org/', listId: null })
    const moved = saveLink(added, { ...added.links.at(-1)!, name: ' Home ', listId: 'docs' })
    expect(moved.links.at(-1)).toMatchObject({ name: 'Home', listId: 'docs' })
    expect(removeLink(moved, 'new')).toEqual(saved)
    expect(() => saveLink(saved, { ...saved.links[0]!, listId: 'missing' })).toThrow('existing list')
    expect(saved).toEqual(collection())
  })

  it('enforces readable single line names and preserves invalid stored payloads', () => {
    const saved = collection()
    expect(() => saveLink(saved, { ...saved.links[0]!, name: 'one\ntwo' })).toThrow('one line')
    expect(() => saveList(saved, { ...saved.lists[0]!, name: ' ' })).toThrow('Give the list a name')
    expect(() => saveList(saved, { ...saved.lists[0]!, name: 'x'.repeat(101) })).toThrow('100 characters')
    expect(() => readCollection({ ...saved, links: [{ ...saved.links[0], url: 'javascript:alert(1)' }] })).toThrow('Your data has been retained.')
    expect(() => readCollection({ ...saved, lists: [{ ...saved.lists[0], name: ' Work ' }] })).toThrow('Your data has been retained.')
  })

  it('accepts deeply nested lists without recursive validation', () => {
    const lists = Array.from({ length: 12000 }, (_, index) => ({
      id: `list-${index}`, name: 'List', parentId: index ? `list-${index - 1}` : null, collapsed: false,
    }))
    expect(readCollection({ version: 1, links: [], lists }).lists).toHaveLength(12000)
  })
})

describe('moving links and lists', () => {
  it('moves a link into a collapsed list and reveals it without changing its identity or content', () => {
    const saved = collection()
    saved.links[0]!.name = 'Latest name'
    saved.links[0]!.url = 'https://example.org/latest'
    const moved = moveEntry(saved, { kind: 'link', id: 'quick' }, 'docs')
    expect(moved.links).toEqual(saved.links.map(item => item.id === 'quick' ? { ...item, listId: 'docs' } : item))
    expect(moved.lists).toEqual(saved.lists.map(item => item.id === 'docs' ? { ...item, collapsed: false } : item))
    expect(saved.links[0]!.listId).toBeNull()
    expect(saved.lists[1]!.collapsed).toBe(true)
  })

  it('moves a list and its complete subtree while retaining order and the source collapse state', () => {
    const saved = collection()
    saved.lists[3]!.collapsed = true
    const moved = moveEntry(saved, { kind: 'list', id: 'docs' }, 'personal')
    expect(moved.lists).toEqual(saved.lists.map(item => item.id === 'docs'
      ? { ...item, parentId: 'personal' }
      : item.id === 'personal' ? { ...item, collapsed: false } : item))
    expect(moved.links).toEqual(saved.links)
    expect(listChoices(moved).map(item => item.label)).toEqual(['Work', 'Personal', 'Personal / Docs', 'Personal / Docs / Vue'])
    expect(saved.lists[1]!.parentId).toBe('work')
  })

  it('returns links to Quick links and lists to the top level', () => {
    const saved = collection()
    const quick = moveEntry(saved, { kind: 'link', id: 'guide' }, null)
    expect(quick.links.find(item => item.id === 'guide')).toEqual({ ...saved.links[1], listId: null })
    expect(quick.lists).toEqual(saved.lists)
    const topLevel = moveEntry(saved, { kind: 'list', id: 'docs' }, null)
    expect(topLevel.lists.find(item => item.id === 'docs')).toEqual({ ...saved.lists[1], parentId: null })
    expect(topLevel.lists.find(item => item.id === 'vue')!.parentId).toBe('docs')
    expect(topLevel.links).toEqual(saved.links)
  })

  it('leaves same-parent drops untouched, including collapsed state', () => {
    const saved = collection()
    expect(moveEntry(saved, { kind: 'link', id: 'guide' }, 'docs')).toBe(saved)
    expect(moveEntry(saved, { kind: 'list', id: 'vue' }, 'docs')).toBe(saved)
    expect(moveEntry(saved, { kind: 'link', id: 'quick' }, null)).toBe(saved)
    expect(moveEntry(saved, { kind: 'list', id: 'work' }, null)).toBe(saved)
    expect(saved).toEqual(collection())
  })

  it('rejects moving a list inside itself or a descendant without changing the collection', () => {
    const saved = collection()
    expect(() => moveEntry(saved, { kind: 'list', id: 'work' }, 'work')).toThrow('itself or one of its nested lists')
    expect(() => moveEntry(saved, { kind: 'list', id: 'work' }, 'vue')).toThrow('itself or one of its nested lists')
    expect(saved).toEqual(collection())
  })

  it('refuses to recreate a source or destination removed since dragging began', () => {
    const saved = collection()
    expect(() => moveEntry(saved, { kind: 'link', id: 'removed' }, 'work')).toThrow('link was removed')
    expect(() => moveEntry(saved, { kind: 'list', id: 'removed' }, 'work')).toThrow('list was removed')
    expect(() => moveEntry(saved, { kind: 'link', id: 'quick' }, 'removed')).toThrow('destination list was removed')
    expect(() => moveEntry(saved, { kind: 'list', id: 'docs' }, 'removed')).toThrow('destination list was removed')
    expect(saved).toEqual(collection())
  })

  it('rejects unsupported records before moving or accepting a same-parent drop', () => {
    const saved = { ...collection(), version: 5 } as unknown as LinkCollection
    const before = structuredClone(saved)
    expect(() => moveEntry(saved, { kind: 'link', id: 'quick' }, 'docs')).toThrow('Your data has been retained.')
    expect(() => moveEntry(saved, { kind: 'link', id: 'quick' }, null)).toThrow('Your data has been retained.')
    expect(saved).toEqual(before)
  })
})

describe('mixed entry order', () => {
  const order = (saved: LinkCollection, parentId: string | null) => orderedEntries(saved, parentId).map(item => item.id)

  it('migrates version 2 to the existing links-before-lists order without changing favourites or saved data', () => {
    const { entryOrder: _entryOrder, ...current } = collection()
    const legacy = { ...current, version: 2, favouriteIds: ['guide', 'quick'] }
    const before = structuredClone(legacy)
    const migrated = readCollection(legacy)
    expect(migrated).toEqual({ ...collection(), favouriteIds: ['guide', 'quick'] })
    expect(order(migrated, null)).toEqual(['quick', 'work', 'personal'])
    expect(order(migrated, 'docs')).toEqual(['guide', 'vue'])
    expect(legacy).toEqual(before)
    migrated.entryOrder.reverse()
    expect(legacy).toEqual(before)
  })

  it.each([
    undefined, null, 'quick', [],
    ['quick', 'guide', 'reference', 'work', 'docs', 'vue'],
    ['quick', 'guide', 'reference', 'work', 'docs', 'vue', 'vue'],
    ['quick', 'guide', 'reference', 'work', 'docs', 'vue', 'missing'],
    ['quick', 'guide', 'reference', 'work', 'docs', 'vue', null],
    ['quick', 'guide', 'reference', 'work', 'docs', 'vue', 'personal', 'extra'],
  ])('retains malformed saved ordering %s', entryOrder => {
    const saved = { ...collection(), entryOrder }
    const before = structuredClone(saved)
    expect(() => readCollection(saved)).toThrow('Your data has been retained.')
    expect(saved).toEqual(before)
  })

  it('reorders top-level links and lists together before, after, and at the end', () => {
    const saved = collection()
    const first = moveEntry(saved, { kind: 'list', id: 'personal' }, null, { id: 'quick', position: 'before' })
    expect(order(first, null)).toEqual(['personal', 'quick', 'work'])
    const second = moveEntry(first, { kind: 'link', id: 'quick' }, null, { id: 'work', position: 'after' })
    expect(order(second, null)).toEqual(['personal', 'work', 'quick'])
    const third = moveEntry(second, { kind: 'list', id: 'personal' }, null, null)
    expect(order(third, null)).toEqual(['work', 'quick', 'personal'])
    expect(third.links).toEqual(saved.links)
    expect(third.lists).toEqual(saved.lists)
    expect(readCollection(third)).toEqual(third)
    expect(order(saved, null)).toEqual(['quick', 'work', 'personal'])
  })

  it('interleaves nested lists and links while preserving their descendants and favourites', () => {
    const saved = { ...collection(), favouriteIds: ['guide', 'reference'] }
    const reordered = moveEntry(saved, { kind: 'list', id: 'vue' }, 'docs', { id: 'guide', position: 'before' })
    expect(order(reordered, 'docs')).toEqual(['vue', 'guide'])
    expect(reordered.links).toEqual(saved.links)
    expect(reordered.lists).toEqual(saved.lists.map(item => item.id === 'docs' ? { ...item, collapsed: false } : item))
    expect(reordered.favouriteIds).toEqual(saved.favouriteIds)
    expect(order(reordered, 'vue')).toEqual(['reference'])
    expect(order(saved, 'docs')).toEqual(['guide', 'vue'])
  })

  it('moves between parents directly before or after a destination sibling and appends for heading drops', () => {
    const saved = collection()
    const first = moveEntry(saved, { kind: 'link', id: 'quick' }, 'docs', { id: 'vue', position: 'after' })
    expect(order(first, 'docs')).toEqual(['guide', 'vue', 'quick'])
    expect(order(first, null)).toEqual(['work', 'personal'])
    const second = moveEntry(first, { kind: 'list', id: 'personal' }, 'docs', { id: 'guide', position: 'before' })
    expect(order(second, 'docs')).toEqual(['personal', 'guide', 'vue', 'quick'])
    expect(order(second, null)).toEqual(['work'])
    const third = moveEntry(second, { kind: 'list', id: 'docs' }, null)
    expect(order(third, null)).toEqual(['work', 'docs'])
    expect(order(third, 'docs')).toEqual(['personal', 'guide', 'vue', 'quick'])
  })

  it('leaves visually unchanged placements untouched', () => {
    const saved = collection()
    expect(moveEntry(saved, { kind: 'link', id: 'quick' }, null, { id: 'quick', position: 'before' })).toBe(saved)
    expect(moveEntry(saved, { kind: 'link', id: 'quick' }, null, { id: 'work', position: 'before' })).toBe(saved)
    expect(moveEntry(saved, { kind: 'list', id: 'personal' }, null, { id: 'work', position: 'after' })).toBe(saved)
    expect(moveEntry(saved, { kind: 'list', id: 'personal' }, null, null)).toBe(saved)
  })

  it('rejects missing or moved placement anchors without changing unrelated entries', () => {
    const saved = collection()
    expect(() => moveEntry(saved, { kind: 'link', id: 'quick' }, null, { id: 'removed', position: 'before' })).toThrow('destination entry was removed')
    expect(() => moveEntry(saved, { kind: 'link', id: 'quick' }, null, { id: 'guide', position: 'after' })).toThrow('destination entry was moved')
    expect(() => moveEntry(saved, { kind: 'list', id: 'work' }, 'docs', { id: 'guide', position: 'before' })).toThrow('itself or one of its nested lists')
    expect(saved).toEqual(collection())
  })

  it('retains mixed order through edits, appends additions and reparented entries, and removes deleted IDs', () => {
    const saved = moveEntry(collection(), { kind: 'list', id: 'vue' }, 'docs', { id: 'guide', position: 'before' })
    const editedLink = saveLink(saved, { ...saved.links[1]!, name: 'New title', url: 'https://example.com/new' })
    const editedList = saveList(editedLink, { ...saved.lists[1]!, name: 'Documents', collapsed: true })
    expect(editedList.entryOrder).toEqual(saved.entryOrder)
    const addedLink = saveLink(editedList, { id: 'new-link', name: 'New', url: 'https://example.org/', listId: 'docs' })
    const addedList = saveList(addedLink, { id: 'new-list', name: 'New list', collapsed: false, parentId: 'docs' })
    expect(order(addedList, 'docs')).toEqual(['vue', 'guide', 'new-link', 'new-list'])
    const moved = saveLink(addedList, { ...addedList.links[0]!, listId: 'docs' })
    expect(order(moved, 'docs')).toEqual(['vue', 'guide', 'new-link', 'new-list', 'quick'])
    const removed = removeLink(moved, 'new-link')
    expect(order(removed, 'docs')).toEqual(['vue', 'guide', 'new-list', 'quick'])
    expect(removed.entryOrder).not.toContain('new-link')
    expect(readCollection(removed)).toEqual(removed)
  })

  it('promotes a deleted list’s mixed contents into its former position', () => {
    let saved = saveLink(collection(), { id: 'work-link', name: 'Work link', url: 'https://example.org/', listId: 'work' })
    saved = moveEntry(saved, { kind: 'list', id: 'docs' }, 'work', { id: 'work-link', position: 'after' })
    saved = moveEntry(saved, { kind: 'list', id: 'vue' }, 'docs', { id: 'guide', position: 'before' })
    expect(order(saved, 'work')).toEqual(['work-link', 'docs'])
    expect(order(saved, 'docs')).toEqual(['vue', 'guide'])
    const removed = removeList(saved, 'docs')
    expect(order(removed, 'work')).toEqual(['work-link', 'vue', 'guide'])
    expect(order(removed, 'vue')).toEqual(['reference'])
    expect(removed.entryOrder).not.toContain('docs')
    const rootRemoved = removeList(saved, 'work')
    expect(order(rootRemoved, null)).toEqual(['quick', 'work-link', 'docs', 'personal'])
    expect(order(rootRemoved, 'docs')).toEqual(['vue', 'guide'])
    expect(readCollection(rootRemoved)).toEqual(rootRemoved)
  })

  it('orders parent choices by the chosen list order', () => {
    const saved = moveEntry(collection(), { kind: 'list', id: 'personal' }, null, { id: 'work', position: 'before' })
    expect(listChoices(saved).map(item => item.id)).toEqual(['personal', 'work', 'docs', 'vue'])
    expect(listChoices(saved, 'docs').map(item => item.id)).toEqual(['personal', 'work'])
  })
})

describe('favourite links', () => {
  it('migrates version 1 without changing its links, hierarchy, or saved record', () => {
    const { favouriteIds: _favouriteIds, entryOrder: _entryOrder, ...current } = collection()
    const legacy = { ...current, version: 1 }
    const before = structuredClone(legacy)
    const migrated = readCollection(legacy)
    expect(migrated).toEqual(collection())
    expect(legacy).toEqual(before)
    migrated.links[0]!.name = 'Updated'
    expect(legacy.links[0]!.name).toBe('')
  })

  it('reads a detached ordered list of favourite identities', () => {
    const saved = { ...collection(), favouriteIds: ['reference', 'quick'] }
    const parsed = readCollection(saved)
    expect(parsed).toEqual(saved)
    parsed.favouriteIds.reverse()
    expect(saved.favouriteIds).toEqual(['reference', 'quick'])
  })

  it.each([undefined, null, 'quick', [null], ['missing'], ['work'], ['quick', 'quick']])('retains malformed favourites %s', favouriteIds => {
    const saved = { ...collection(), favouriteIds }
    const before = structuredClone(saved)
    expect(() => readCollection(saved)).toThrow('Your data has been retained.')
    expect(saved).toEqual(before)
  })

  it('appends favourites without moving or duplicating the underlying links', () => {
    const saved = collection()
    const first = setFavourite(saved, 'guide', true)
    const second = setFavourite(first, 'quick', true)
    expect(second.favouriteIds).toEqual(['guide', 'quick'])
    expect(second.links).toEqual(saved.links)
    expect(second.lists).toEqual(saved.lists)
    expect(saved.favouriteIds).toEqual([])
    expect(setFavourite(second, 'quick', true)).toBe(second)
    expect(setFavourite(second, 'reference', false)).toBe(second)
    const removed = setFavourite(second, 'guide', false)
    expect(removed.favouriteIds).toEqual(['quick'])
    expect(removed.links).toEqual(saved.links)
    expect(setFavourite(removed, 'guide', true).favouriteIds).toEqual(['quick', 'guide'])
  })

  it('moves favourites before another or to the end independently of link order', () => {
    const saved = { ...collection(), favouriteIds: ['quick', 'guide', 'reference'] }
    const first = reorderFavourite(saved, 'reference', 'quick')
    expect(first.favouriteIds).toEqual(['reference', 'quick', 'guide'])
    const second = reorderFavourite(first, 'quick', null)
    expect(second.favouriteIds).toEqual(['reference', 'guide', 'quick'])
    expect(second.links).toEqual(saved.links)
    expect(second.lists).toEqual(saved.lists)
    expect(saved.favouriteIds).toEqual(['quick', 'guide', 'reference'])
    expect(reorderFavourite(saved, 'quick', 'guide')).toBe(saved)
    expect(reorderFavourite(saved, 'guide', 'guide')).toBe(saved)
    expect(reorderFavourite(saved, 'reference', null)).toBe(saved)
  })

  it('retains favourites while editing, reparenting, or deleting their list', () => {
    const saved = { ...collection(), favouriteIds: ['guide', 'quick'] }
    expect(saveLink(saved, { ...saved.links[1]!, name: 'Updated', url: 'https://vuejs.org/new' }).favouriteIds).toEqual(saved.favouriteIds)
    expect(saveList(saved, { ...saved.lists[1]!, name: 'Updated' }).favouriteIds).toEqual(saved.favouriteIds)
    expect(moveEntry(saved, { kind: 'link', id: 'guide' }, 'personal').favouriteIds).toEqual(saved.favouriteIds)
    expect(removeList(saved, 'docs').favouriteIds).toEqual(saved.favouriteIds)
    const removed = removeLink(saved, 'guide')
    expect(removed.favouriteIds).toEqual(['quick'])
    expect(readCollection(removed)).toEqual(removed)
  })

  it('applies ordering to the latest record and preserves concurrent content and additions', () => {
    const saved = collection()
    saved.links[0]!.name = 'Latest name'
    saved.links[0]!.url = 'https://example.org/latest'
    saved.favouriteIds = ['reference', 'quick', 'guide']
    const reordered = reorderFavourite(saved, 'guide', 'quick')
    expect(reordered.favouriteIds).toEqual(['reference', 'guide', 'quick'])
    expect(reordered.links).toEqual(saved.links)
  })

  it('rejects removed sources or destinations without recreating links or favourites', () => {
    const saved = { ...collection(), favouriteIds: ['quick', 'guide'] }
    expect(() => setFavourite(saved, 'removed', true)).toThrow('link was removed')
    expect(() => setFavourite(saved, 'removed', false)).toThrow('link was removed')
    expect(() => reorderFavourite(saved, 'reference', 'quick')).toThrow('favourite was removed')
    expect(() => reorderFavourite(saved, 'quick', 'reference')).toThrow('destination favourite was removed')
    expect(() => reorderFavourite(saved, 'removed', null)).toThrow('favourite was removed')
    expect(saved.favouriteIds).toEqual(['quick', 'guide'])
    expect(saved.links).toEqual(collection().links)
  })

  it('rejects unsupported records even when the requested change would be a no-op', () => {
    const saved = { ...collection(), version: 5, favouriteIds: ['quick'] } as unknown as LinkCollection
    expect(() => setFavourite(saved, 'quick', true)).toThrow('Your data has been retained.')
    expect(() => reorderFavourite(saved, 'quick', null)).toThrow('Your data has been retained.')
    expect(saved.version).toBe(5)
  })
})

describe('link opening preference', () => {
  it.each([1, 2, 3])('migrates version %s with the existing new-tab behaviour without mutating storage', version => {
    const { openInNewTab: _openInNewTab, ...current } = collection()
    const legacy = { ...current, version, favouriteIds: ['guide', 'quick'] }
    const before = structuredClone(legacy)
    const migrated = readCollection(legacy)
    expect(migrated).toEqual({ ...collection(), favouriteIds: version === 1 ? [] : ['guide', 'quick'] })
    expect(legacy).toEqual(before)
  })

  it('keeps version 3 mixed order and favourites when introducing the preference', () => {
    const { openInNewTab: _openInNewTab, ...current } = collection()
    const legacy = { ...current, version: 3, favouriteIds: ['reference', 'quick'], entryOrder: [...current.entryOrder].reverse() }
    expect(readCollection(legacy)).toEqual({ ...legacy, version: 4, openInNewTab: true })
  })

  it.each([undefined, null, 0, 1, 'true', 'false', {}, []])('retains a version 4 record with invalid preference %s', openInNewTab => {
    const saved = { ...collection(), openInNewTab }
    const before = structuredClone(saved)
    expect(() => readCollection(saved)).toThrow('Your data has been retained.')
    expect(saved).toEqual(before)
  })

  it('retains the current-tab preference through edits, favourites, moves, and deletion', () => {
    const saved = { ...collection(), openInNewTab: false, favouriteIds: ['quick', 'guide'] }
    expect(readCollection(saved).openInNewTab).toBe(false)
    expect(saveLink(saved, { ...saved.links[0]!, name: 'Updated' }).openInNewTab).toBe(false)
    expect(saveList(saved, { ...saved.lists[0]!, name: 'Updated' }).openInNewTab).toBe(false)
    expect(setFavourite(saved, 'reference', true).openInNewTab).toBe(false)
    expect(reorderFavourite(saved, 'guide', 'quick').openInNewTab).toBe(false)
    expect(moveEntry(saved, { kind: 'link', id: 'quick' }, 'docs').openInNewTab).toBe(false)
    expect(removeLink(saved, 'quick').openInNewTab).toBe(false)
    expect(removeList(saved, 'docs').openInNewTab).toBe(false)
  })
})

describe('saved link addresses', () => {
  it('normalizes HTTP(S) addresses while preserving paths, queries, and fragments', () => {
    expect(normalizeUrl(' HTTPS://EXAMPLE.COM/a?query=one#part ')).toBe('https://example.com/a?query=one#part')
    expect(normalizeUrl('http://localhost:8080/')).toBe('http://localhost:8080/')
  })

  it.each([
    ['example.com', 'https://example.com/'],
    [' WWW.Example.com/docs?query=one#part ', 'https://www.example.com/docs?query=one#part'],
    ['localhost:3000/path', 'https://localhost:3000/path'],
    ['127.0.0.1:3000/', 'https://127.0.0.1:3000/'],
    ['[::1]:3000/', 'https://[::1]:3000/'],
    ['example.com:8443/path', 'https://example.com:8443/path'],
  ])('defaults prefixless address %s to HTTPS', (address, expected) => {
    expect(normalizeUrl(address)).toBe(expected)
  })

  it('saves prefixless input as HTTPS without changing existing explicit HTTP links', () => {
    const saved = collection()
    saved.links[0]!.url = 'http://example.com/legacy?query=one#part'
    const added = saveLink(saved, { id: 'new', name: '', url: 'example.org/docs', listId: null })
    expect(added.links.at(-1)?.url).toBe('https://example.org/docs')
    expect(added.links[0]!.url).toBe('http://example.com/legacy?query=one#part')
    expect(readCollection(saved).links[0]!.url).toBe('http://example.com/legacy?query=one#part')
  })

  it.each([
    '', '/relative', './relative', '../relative', '//example.com', '\\example.com', 'https:example.com',
    'https:///example.com', 'javascript:alert(1)', 'javascript:123', 'data:text/html,hello',
    'file:///tmp/readme', 'ftp://example.com/', 'https://user:secret@example.com/', 'https://user@example.com/',
    'user:secret@example.com', 'user@example.com', 'example.com/one two', 'https://example.com/one\ntwo',
    'https://example.com/' + 'a'.repeat(4096), 'example.com/' + 'a'.repeat(4080),
  ])('rejects unsafe or incomplete address %s', address => {
    expect(() => normalizeUrl(address)).toThrow(/HTTP|address/)
  })
})
