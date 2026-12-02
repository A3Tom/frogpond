import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Json, PluginContext } from '../../src/plugins/sdk'
import { readPageDetails } from './browser'
import { searchLinks } from './search'

vi.mock('./browser', () => ({ readPageDetails: vi.fn() }))
beforeEach(() => { vi.mocked(readPageDetails).mockResolvedValue({ title: '', faviconUrl: null }) })

function setup(saved: Json) {
  const write = vi.fn()
  const controller = new AbortController()
  const context: PluginContext = {
    id: 'curated.links', signal: controller.signal,
    storage: { read: fallback => structuredClone(saved) as typeof fallback, write, subscribe: () => () => {} },
    connections: { list: () => [], subscribe: () => () => {} },
    query: vi.fn(), openPanel: vi.fn(), reportError: vi.fn(),
  }
  return { context, write, controller }
}

describe('Links search provider', () => {
  it('searches nested and collapsed lists, unnamed links and permitted page titles without rewriting a legacy record', async () => {
    const saved = {
      version: 1,
      lists: [
        { id: 'work', name: 'Work', parentId: null, collapsed: true },
        { id: 'projects', name: 'Projects', parentId: 'work', collapsed: true },
      ],
      links: [
        { id: 'frogpond', name: 'Frogpond', url: 'https://example.com/project', listId: 'projects' },
        { id: 'plain', name: '', url: 'https://example.com/', listId: null },
      ],
    }
    const original = structuredClone(saved)
    vi.mocked(readPageDetails).mockImplementation(async url => ({ title: url.endsWith('/project') ? 'Frogpond project home' : '', faviconUrl: null }))
    const { context, write } = setup(saved)
    const result = await searchLinks(context, { signal: new AbortController().signal })
    expect(result.items).toEqual([
      { id: 'frogpond', title: 'Frogpond', description: 'Work / Projects · https://example.com/project', keywords: ['https://example.com/project', 'Work / Projects', 'Frogpond project home'], url: 'https://example.com/project' },
      { id: 'plain', title: 'https://example.com/', description: 'Quick links · https://example.com/', keywords: ['https://example.com/', 'Quick links'], url: 'https://example.com/' },
    ])
    expect(result.error).toBeUndefined()
    expect(saved).toEqual(original)
    expect(write).not.toHaveBeenCalled()
  })

  it('uses the exact history title for an unnamed link, with saved names taking precedence', async () => {
    const { context } = setup({ version: 1, lists: [], links: [
      { id: 'one', name: '', url: 'https://example.com/', listId: null },
      { id: 'two', name: 'My name', url: 'https://example.com/', listId: null },
    ] })
    vi.mocked(readPageDetails).mockResolvedValue({ title: 'A visited page', faviconUrl: null })
    const { items } = await searchLinks(context, { signal: new AbortController().signal })
    expect(items.map(item => item.title)).toEqual(['A visited page', 'My name'])
    expect(readPageDetails).toHaveBeenCalledTimes(1)
  })

  it('keeps saved links usable if browser details fail', async () => {
    const { context } = setup({ version: 1, lists: [], links: [{ id: 'one', name: 'Frogpond', url: 'https://example.com/', listId: null }] })
    vi.mocked(readPageDetails).mockRejectedValue(new Error('private browser detail failure'))
    const result = await searchLinks(context, { signal: new AbortController().signal })
    expect(result.items[0]?.title).toBe('Frogpond')
    expect(result.error).toContain('Saved names and addresses are still searchable')
    expect(result.error).not.toContain('private')
  })

  it('retains unsupported records and honours cancellation before storage or browser work', async () => {
    const { context, write, controller } = setup({ version: 99, links: [], lists: [] })
    await expect(searchLinks(context, { signal: new AbortController().signal })).rejects.toThrow('retained')
    expect(write).not.toHaveBeenCalled()
    controller.abort()
    await expect(searchLinks(context, { signal: new AbortController().signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(readPageDetails).not.toHaveBeenCalled()
  })
})
