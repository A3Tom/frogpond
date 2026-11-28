import { describe, expect, it } from 'vitest'
import { emptyCollection, listChoices, normalizeUrl, readCollection, removeLink, removeList, saveLink, saveList, type LinkCollection } from './model'

function collection(): LinkCollection {
  return {
    version: 1,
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
    expect(emptyCollection()).toEqual({ version: 1, links: [], lists: [] })
  })

  it.each([
    null, [], { version: 2, links: [], lists: [] }, { version: 1, links: [] },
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
