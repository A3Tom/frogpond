import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Json, PluginContext, PluginSearch, SearchProviderResult, ViewContext } from '../../src/plugins/sdk'
import SearchView from './SearchView.vue'
import SearchSettings from './SearchSettings.vue'

const wrappers: { unmount(): void }[] = []
afterEach(() => { for (const wrapper of wrappers.splice(0)) wrapper.unmount(); document.body.innerHTML = '' })

function setup(initial: Json = { version: 1, disabledProviderIds: [] }) {
  let saved = initial
  const storageListeners = new Set<() => void>()
  const searchListeners = new Set<() => void>()
  const results: SearchProviderResult[] = [
    { providerId: 'curated.links', items: [{ id: 'link', title: 'Frogpond docs', url: 'https://example.com/frogpond' }] },
    { providerId: 'repository.activity', items: [{ id: 'repo', title: 'Frogpond', description: '/home/projects/frogpond' }] },
  ]
  const query = vi.fn<PluginSearch['query']>(async ids => results.filter(result => ids.includes(result.providerId)))
  const open = vi.fn()
  const context: PluginContext = {
    id: 'fuzzy.finder', signal: new AbortController().signal,
    storage: {
      read: <T extends Json>(_fallback: T): T => structuredClone(saved) as T,
      write: value => { saved = structuredClone(value); for (const listener of storageListeners) listener() },
      subscribe: listener => { storageListeners.add(listener); return () => storageListeners.delete(listener) },
    },
    connections: { list: () => [], subscribe: () => () => {} },
    query: vi.fn(), openPanel: vi.fn(), reportError: vi.fn(),
    search: {
      list: () => [{ id: 'curated.links', name: 'Links' }, { id: 'repository.activity', name: 'Repositories' }], query, open,
      subscribe: listener => { searchListeners.add(listener); return () => searchListeners.delete(listener) },
    },
  }
  const focusHandler = vi.fn()
  const view: ViewContext = { kind: 'panel', signal: new AbortController().signal, reportError: vi.fn(), setFocusHandler: focusHandler }
  return { context, view, query, open, focusHandler, results, searchListeners, storageListeners, saved: () => saved }
}

describe('search provider choices', () => {
  it('turns Links off independently, persists exclusions and updates a live finder', async () => {
    const fixture = setup({ version: 1, disabledProviderIds: [], future: 'keep' })
    const settings = mount(SearchSettings, { props: { context: fixture.context } }); wrappers.push(settings)
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view } }); wrappers.push(finder)
    expect(settings.text()).toContain('/links')
    expect(settings.text()).toContain('/repos')
    await finder.get('input').setValue('frogpond')
    await flushPromises()
    expect(finder.findAll('[role="option"]')).toHaveLength(2)
    await settings.get('[aria-label="Search Links"]').setValue(false)
    await flushPromises()
    expect(fixture.saved()).toEqual({ version: 1, disabledProviderIds: ['curated.links'], future: 'keep' })
    expect(settings.get('[aria-label="Search Repositories"]').element).toHaveProperty('checked', true)
    expect(finder.findAll('[role="option"]')).toHaveLength(1)
    expect(finder.text()).toContain('/home/projects/frogpond')
    expect(fixture.query).toHaveBeenLastCalledWith(['repository.activity'], expect.anything())
    await settings.get('[aria-label="Search Repositories"]').setValue(false)
    await settings.get('[aria-label="Search Links"]').setValue(true)
    await flushPromises()
    expect(finder.findAll('[role="option"]')).toHaveLength(1)
    expect(finder.text()).toContain('Frogpond docs')
  })
  it('retains an unsupported saved format and prevents editing', async () => {
    const fixture = setup({ version: 9, disabledProviderIds: ['curated.links'] })
    const settings = mount(SearchSettings, { props: { context: fixture.context } }); wrappers.push(settings)
    expect(settings.text()).toContain('retained')
    expect(settings.get('input').attributes('disabled')).toBeDefined()
    expect(fixture.saved()).toEqual({ version: 9, disabledProviderIds: ['curated.links'] })
  })
})

describe('scoped searches', () => {
  it('ranks the remaining terms and queries only the requested provider', async () => {
    const fixture = setup()
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view } }); wrappers.push(finder)
    const input = finder.get('input')
    await input.setValue('/LiNkS frogpond')
    await flushPromises()
    expect(fixture.query).toHaveBeenLastCalledWith(['curated.links'], expect.anything())
    expect(finder.findAll('[role="option"]').map(option => option.get('.fuzzy-result-title').text())).toEqual(['Frogpond docs'])

    await input.setValue('/links frogpond docs')
    await flushPromises()
    expect(fixture.query).toHaveBeenCalledOnce()
    expect(finder.findAll('[role="option"]')).toHaveLength(1)

    await input.setValue('/RePoS frogpond projects')
    await flushPromises()
    expect(fixture.query).toHaveBeenLastCalledWith(['repository.activity'], expect.anything())
    expect(finder.findAll('[role="option"]').map(option => option.get('.fuzzy-result-title').text())).toEqual(['Frogpond'])

    await input.setValue('/repository.activity frogpond')
    await flushPromises()
    expect(fixture.query).toHaveBeenCalledTimes(2)
    expect(finder.findAll('[role="option"]')).toHaveLength(1)
  })

  it('cancels a pending request when the scope changes and drops its updates and warnings', async () => {
    const fixture = setup()
    let complete!: (value: SearchProviderResult[]) => void
    let options: Parameters<PluginSearch['query']>[1]
    fixture.query.mockImplementationOnce((_ids, requestOptions) => {
      options = requestOptions
      return new Promise(resolve => { complete = resolve })
    })
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view } }); wrappers.push(finder)
    const input = finder.get('input')
    await input.setValue('/links frogpond')
    const linkSnapshot = { ...fixture.results[0]!, error: 'Links could only load saved titles.' }
    options?.onUpdate?.(linkSnapshot)
    await finder.vm.$nextTick()
    expect(finder.text()).toContain('Frogpond docs')
    expect(finder.text()).toContain(linkSnapshot.error)

    await input.setValue('/repos frogpond')
    expect(options?.signal?.aborted).toBe(true)
    options?.onUpdate?.(linkSnapshot)
    complete([linkSnapshot])
    await flushPromises()
    expect(fixture.query).toHaveBeenLastCalledWith(['repository.activity'], expect.anything())
    expect(finder.findAll('[role="option"]').map(option => option.get('.fuzzy-result-title').text())).toEqual(['Frogpond'])
    expect(finder.text()).not.toContain('Frogpond docs')
    expect(finder.text()).not.toContain(linkSnapshot.error)
  })

  it('reports a scope excluded in Fuzzy Find settings without querying other providers', async () => {
    const fixture = setup({ version: 1, disabledProviderIds: ['curated.links'] })
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view } }); wrappers.push(finder)
    await finder.get('input').setValue('/links frogpond')
    await flushPromises()
    expect(fixture.query).not.toHaveBeenCalled()
    expect(finder.get('[role="status"]').text()).toBe('No search source available for /links.')
    expect(finder.findAll('[role="option"]')).toHaveLength(0)
  })

  it('scopes other plugins by package ID and keeps the scope when a provider disappears', async () => {
    const fixture = setup()
    const search = fixture.context.search!
    const providers = search.list()
    const list = vi.spyOn(search, 'list').mockReturnValue([...providers, { id: 'work.notes', name: 'Work notes' }])
    const snapshot = { providerId: 'work.notes', items: [{ id: 'note', title: 'Frogpond notes' }] }
    let complete!: (value: SearchProviderResult[]) => void
    fixture.query.mockImplementationOnce((_ids, options) => {
      options?.onUpdate?.(snapshot)
      return new Promise(resolve => { complete = resolve })
    })
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view } }); wrappers.push(finder)
    await finder.get('input').setValue('/work.notes frogpond')
    expect(fixture.query).toHaveBeenLastCalledWith(['work.notes'], expect.anything())
    expect(finder.get('[role="option"]').text()).toContain('Frogpond notes')

    list.mockReturnValue(providers)
    for (const listener of fixture.searchListeners) listener()
    complete([snapshot])
    await flushPromises()
    expect(fixture.query).toHaveBeenCalledOnce()
    expect(finder.get('[role="status"]').text()).toBe('No search source available for /work.notes.')
    expect(finder.findAll('[role="option"]')).toHaveLength(0)
  })

  it('waits for a term after a bare scope and keeps slash paths searchable', async () => {
    const fixture = setup()
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view } }); wrappers.push(finder)
    const input = finder.get('input')
    await input.setValue('/')
    expect(finder.text()).toContain('/links')
    expect(finder.text()).toContain('/repos')
    await input.setValue('/links ')
    expect(fixture.query).not.toHaveBeenCalled()
    expect(finder.get('[role="status"]').text()).toBe('Enter a search term for Links.')

    await input.setValue('/home/projects')
    await flushPromises()
    expect(fixture.query).toHaveBeenCalledOnce()
    expect(fixture.query).toHaveBeenLastCalledWith(['curated.links', 'repository.activity'], expect.anything())
    expect(finder.findAll('[role="option"]').map(option => option.get('.fuzzy-result-title').text())).toEqual(['Frogpond'])
  })
})

describe('search view lifecycle and keyboard', () => {
  it('shows fast and cached provider updates while a slow source is still refreshing', async () => {
    const fixture = setup()
    let complete!: (value: SearchProviderResult[]) => void
    let update!: NonNullable<Parameters<PluginSearch['query']>[1]>['onUpdate']
    fixture.query.mockImplementationOnce((_ids, options) => {
      update = options?.onUpdate
      return new Promise(resolve => { complete = resolve })
    })
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view } }); wrappers.push(finder)
    await finder.get('input').setValue('frogpond')
    update?.(fixture.results[0]!)
    await flushPromises()
    expect(finder.findAll('[role="option"]')).toHaveLength(1)
    expect(finder.text()).toContain('Frogpond docs')
    expect(finder.text()).toContain('Searching…')
    update?.(fixture.results[1]!)
    await flushPromises()
    expect(finder.findAll('[role="option"]')).toHaveLength(2)
    await finder.get('input').trigger('keydown', { key: 'Enter' })
    expect(fixture.open).toHaveBeenCalledWith('repository.activity')
    await finder.get('input').setValue('docs')
    expect(finder.findAll('[role="option"]')).toHaveLength(1)
    expect(fixture.query).toHaveBeenCalledOnce()
    complete(fixture.results)
    await flushPromises()
    expect(finder.text()).not.toContain('Searching…')
  })
  it('ignores progressive updates from a cancelled search after its sources change', async () => {
    const fixture = setup()
    let complete!: (value: SearchProviderResult[]) => void
    let update!: NonNullable<Parameters<PluginSearch['query']>[1]>['onUpdate']
    fixture.query.mockImplementationOnce((_ids, options) => {
      update = options?.onUpdate
      return new Promise(resolve => { complete = resolve })
    })
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view } }); wrappers.push(finder)
    await finder.get('input').setValue('frogpond')
    update?.(fixture.results[0]!)
    await finder.vm.$nextTick()
    expect(finder.text()).toContain('Frogpond docs')
    fixture.context.storage.write({ version: 1, disabledProviderIds: ['curated.links'] })
    await flushPromises()
    update?.(fixture.results[0]!)
    complete(fixture.results)
    await flushPromises()
    expect(finder.findAll('[role="option"]')).toHaveLength(1)
    expect(finder.text()).not.toContain('Frogpond docs')
  })
  it('fetches on demand and uses the host focus callback and Enter for local repositories', async () => {
    const fixture = setup()
    fixture.view.kind = 'widget'
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view }, attachTo: document.body }); wrappers.push(finder)
    expect(fixture.query).not.toHaveBeenCalled()
    const reveal = vi.fn()
    finder.get<HTMLInputElement>('input').element.scrollIntoView = reveal
    fixture.focusHandler.mock.calls[0]![0]()
    expect(document.activeElement).toBe(finder.get('input').element)
    expect(reveal).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' })
    await finder.get('input').setValue('frgpd')
    await flushPromises()
    expect(finder.findAll('[role="option"]')).toHaveLength(2)
    await finder.get('input').trigger('keydown', { key: 'Enter' })
    expect(fixture.open).toHaveBeenCalledWith('repository.activity')
    await finder.get('input').setValue('frog')
    await flushPromises()
    expect(fixture.query).toHaveBeenCalledTimes(1)
    await finder.get('input').trigger('keydown', { key: 'Escape' })
    expect(finder.find('[role="listbox"]').exists()).toBe(false)
    expect(document.activeElement).not.toBe(finder.get('input').element)
  })
  it('ignores an obsolete provider response and disposes subscriptions', async () => {
    const fixture = setup()
    let resolveFirst!: (value: SearchProviderResult[]) => void
    fixture.query.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view } }); wrappers.push(finder)
    await finder.get('input').setValue('frog')
    fixture.context.storage.write({ version: 1, disabledProviderIds: ['curated.links'] })
    await flushPromises()
    resolveFirst(fixture.results)
    await flushPromises()
    expect(finder.findAll('[role="option"]')).toHaveLength(1)
    expect(finder.text()).not.toContain('Frogpond docs')
    finder.unmount(); wrappers.splice(wrappers.indexOf(finder), 1)
    expect(fixture.searchListeners.size).toBe(0)
    expect(fixture.storageListeners.size).toBe(0)
  })
  it('clears old account entries immediately while a connection change reloads', async () => {
    const fixture = setup()
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view } }); wrappers.push(finder)
    await finder.get('input').setValue('frog')
    await flushPromises()
    expect(finder.findAll('[role="option"]')).toHaveLength(2)
    let resolveNext!: (value: SearchProviderResult[]) => void
    fixture.query.mockImplementationOnce(() => new Promise(resolve => { resolveNext = resolve }))
    for (const listener of fixture.searchListeners) listener()
    await finder.vm.$nextTick()
    expect(finder.findAll('[role="option"]')).toHaveLength(0)
    expect(finder.text()).not.toContain('Frogpond docs')
    resolveNext([{ providerId: 'repository.activity', items: [] }])
    await flushPromises()
    expect(finder.text()).toContain('No matches.')
  })
  it('keeps panel and widget combobox IDs distinct and controls a real empty listbox', async () => {
    const fixture = setup()
    const widget = mount(SearchView, { props: { context: fixture.context, view: { ...fixture.view, kind: 'widget' } } }); wrappers.push(widget)
    const panel = mount(SearchView, { props: { context: fixture.context, view: { ...fixture.view, kind: 'panel' } } }); wrappers.push(panel)
    expect(widget.get('input').attributes('id')).not.toBe(panel.get('input').attributes('id'))
    await widget.trigger('focusin')
    await widget.get('input').setValue('unmatched')
    await flushPromises()
    expect(widget.get('input').attributes('aria-controls')).toBe(widget.get('[role="listbox"]').attributes('id'))
  })
  it('keeps other provider results after one fails and rereads when starting a new search', async () => {
    const fixture = setup()
    fixture.query.mockResolvedValueOnce([
      { providerId: 'curated.links', items: [], error: 'Links are unavailable.' }, fixture.results[1]!,
    ])
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view } }); wrappers.push(finder)
    await finder.get('input').setValue('frogpond')
    await flushPromises()
    expect(finder.findAll('[role="option"]')).toHaveLength(1)
    expect(finder.text()).toContain('Links are unavailable.')
    expect(finder.find('[aria-label="Refresh search data"]').exists()).toBe(false)
    await finder.get('input').setValue('')
    await finder.get('input').setValue('frogpond')
    await flushPromises()
    expect(fixture.query).toHaveBeenCalledTimes(2)
    expect(finder.findAll('[role="option"]')).toHaveLength(2)
  })
  it('keeps the idle search bar separate and hides widget results when focus leaves', async () => {
    const fixture = setup()
    fixture.view.kind = 'widget'
    const finder = mount(SearchView, { props: { context: fixture.context, view: fixture.view }, attachTo: document.body }); wrappers.push(finder)
    expect(finder.get('label').text()).toBe('Search plugins')
    expect(finder.find('.fuzzy-results-surface').exists()).toBe(false)
    expect(finder.find('button').exists()).toBe(false)
    finder.get<HTMLInputElement>('input').element.focus()
    await finder.get('input').setValue('frogpond')
    await flushPromises()
    expect(finder.find('.fuzzy-results-surface').exists()).toBe(true)
    expect(finder.get('.fuzzy-search-bar').find('.fuzzy-results-surface').exists()).toBe(false)
    expect(finder.text()).not.toContain('Enter to open')
    const surface = finder.get<HTMLElement>('.fuzzy-results-surface').element
    vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue({ top: window.innerHeight - 100 } as DOMRect)
    window.dispatchEvent(new Event('resize'))
    await finder.vm.$nextTick()
    expect(surface.style.maxHeight).toBe('84px')
    finder.get<HTMLInputElement>('input').element.blur()
    await finder.vm.$nextTick()
    expect(finder.find('.fuzzy-results-surface').exists()).toBe(false)
    for (const listener of fixture.searchListeners) listener()
    await flushPromises()
    expect(fixture.query).toHaveBeenCalledTimes(1)
    finder.get<HTMLInputElement>('input').element.focus()
    await flushPromises()
    expect(fixture.query).toHaveBeenCalledTimes(2)
    expect(finder.findAll('[role="option"]')).toHaveLength(2)
  })
})
