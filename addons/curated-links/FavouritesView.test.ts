import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Json, PluginContext, ViewContext } from '../../src/plugins/sdk'
import { emptyCollection, readCollection, type LinkCollection } from './model'

const browser = vi.hoisted(() => ({ pageDetailsAccess: vi.fn(), readPageDetails: vi.fn() }))
vi.mock('./browser', () => browser)
import FavouritesView from './FavouritesView.vue'

let wrapper: VueWrapper | undefined
beforeEach(() => {
  browser.pageDetailsAccess.mockResolvedValue('disabled')
  browser.readPageDetails.mockResolvedValue({ title: '', faviconUrl: null })
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.replaceChildren()
})

function savedLinks(): LinkCollection {
  return {
    version: 4,
    openInNewTab: true,
    entryOrder: ['first', 'second', 'third', 'other', 'work'],
    lists: [{ id: 'work', name: 'Work', parentId: null, collapsed: true }],
    links: [
      { id: 'first', name: 'First favourite', url: 'https://example.com/first', listId: 'work' },
      { id: 'second', name: '', url: 'https://example.com/second', listId: null },
      { id: 'third', name: 'Third favourite with a deliberately long label', url: 'https://example.com/third', listId: null },
      { id: 'other', name: 'Other', url: 'https://example.com/other', listId: 'work' },
    ],
    favouriteIds: ['third', 'first', 'second'],
  }
}
function setup(initial: Json = savedLinks()) {
  let saved = structuredClone(initial)
  let notify = () => {}
  const unsubscribe = vi.fn(() => { notify = () => {} })
  const write = vi.fn((value: Json) => { saved = structuredClone(value); notify() })
  const controller = new AbortController()
  const context: PluginContext = {
    id: 'curated.links', signal: controller.signal,
    storage: {
      read: fallback => structuredClone(saved === undefined ? fallback : saved) as typeof fallback,
      write,
      subscribe: listener => { notify = listener; return unsubscribe },
    },
    connections: { list: () => [], subscribe: () => () => {} },
    query: vi.fn(), openPanel: vi.fn(), reportError: vi.fn(),
  }
  const view: ViewContext = { kind: 'widget', signal: controller.signal, reportError: vi.fn() }
  return {
    write, unsubscribe, controller, context,
    saved: () => readCollection(saved),
    raw: () => saved,
    update(value: Json, notifyChange = true) { saved = structuredClone(value); if (notifyChange) notify() },
    open() { wrapper = mount(FavouritesView, { props: { context, view }, attachTo: document.body }); return wrapper },
  }
}
function order(view: VueWrapper) {
  return view.findAll('[data-favourite-id]').map(link => link.attributes('data-favourite-id'))
}
function transfer() {
  return { effectAllowed: 'none', dropEffect: 'none', clearData: vi.fn(), setData: vi.fn() }
}
function drag(element: Element, type: string, dataTransfer = transfer(), clientX = 0) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(event, { dataTransfer: { value: dataTransfer }, clientX: { value: clientX } })
  element.dispatchEvent(event)
  return event
}
function tile(view: VueWrapper, id: string) {
  const found = view.findAll('.cl-quick-tile').find(item => item.find(`[data-favourite-id="${id}"]`).exists())
  if (!found) throw new Error(`Favourite not found: ${id}`)
  vi.spyOn(found.element, 'getBoundingClientRect').mockReturnValue({ left: 100, width: 80 } as DOMRect)
  return found
}

describe('favourite quick links widget', () => {
  it('uses the saved tab preference, preserves it when reordering, and updates from shared storage', async () => {
    const state = setup({ ...savedLinks(), openInNewTab: false })
    const view = state.open()
    await flushPromises()
    expect(view.findAll('[data-favourite-id]').map(link => link.attributes('target'))).toEqual(['_self', '_self', '_self'])
    expect(state.write).not.toHaveBeenCalled()

    await view.get('[data-favourite-id="third"]').trigger('keydown', { key: 'ArrowRight', altKey: true })
    expect(state.saved().openInNewTab).toBe(false)
    expect(state.saved().favouriteIds).toEqual(['first', 'third', 'second'])

    state.update({ ...state.saved(), openInNewTab: true })
    await flushPromises()
    expect(view.findAll('[data-favourite-id]').map(link => link.attributes('target'))).toEqual(['_blank', '_blank', '_blank'])
    expect(state.write).toHaveBeenCalledOnce()
  })

  it('shows only favourites in their saved order, including links in collapsed lists', async () => {
    const state = setup()
    const view = state.open()
    await flushPromises()
    expect(order(view)).toEqual(['third', 'first', 'second'])
    expect(view.find('[data-favourite-id="other"]').exists()).toBe(false)
    const link = view.get('[data-favourite-id="first"]')
    expect(link.attributes()).toMatchObject({ href: 'https://example.com/first', target: '_blank', rel: 'noopener noreferrer' })
    expect(link.get('.cl-quick-name').text()).toBe('First favourite')
    expect(link.get('.cl-quick-icon').element.nextElementSibling).toBe(link.get('.cl-quick-name').element)
    expect(view.get('[data-favourite-id="second"] .cl-quick-name').text()).toBe('https://example.com/second')
    expect(state.write).not.toHaveBeenCalled()
  })

  it('uses visited titles and local favicons with custom names taking priority and an icon fallback', async () => {
    browser.pageDetailsAccess.mockResolvedValue('available')
    browser.readPageDetails.mockImplementation(async (url: string) => ({ title: `Visited ${url}`, faviconUrl: `chrome-extension://frogpond/_favicon/?pageUrl=${encodeURIComponent(url)}` }))
    const state = setup()
    const view = state.open()
    await flushPromises()
    expect(browser.readPageDetails).toHaveBeenCalledTimes(3)
    expect(view.get('[data-favourite-id="first"] .cl-quick-name').text()).toBe('First favourite')
    expect(view.get('[data-favourite-id="second"] .cl-quick-name').text()).toBe('Visited https://example.com/second')
    const image = view.get('[data-favourite-id="first"] img')
    expect(image.attributes('src')).toMatch(/^chrome-extension:/)
    expect(image.attributes('draggable')).toBe('false')
    await image.trigger('error')
    expect(view.find('[data-favourite-id="first"] img').exists()).toBe(false)
    expect(view.find('[data-favourite-id="first"] svg').exists()).toBe(true)
  })

  it('reorders before or after a drop target without replacing newer link content or hierarchy', async () => {
    const state = setup()
    const view = state.open()
    await flushPromises()
    const source = view.get('[data-favourite-id="second"]')
    const destination = tile(view, 'third')
    const dataTransfer = transfer()
    drag(source.element, 'dragstart', dataTransfer)
    await flushPromises()
    expect(dataTransfer.clearData).toHaveBeenCalled()
    expect(dataTransfer.effectAllowed).toBe('move')
    expect(view.findAll('.cl-quick-tile')).toHaveLength(3)
    const latest = state.saved()
    latest.links[1]!.name = 'Changed in another tab'
    state.update(latest, false)
    expect(drag(destination.element, 'dragover', dataTransfer, 110).defaultPrevented).toBe(true)
    drag(destination.element, 'drop', dataTransfer, 110)
    await flushPromises()
    expect(state.saved().favouriteIds).toEqual(['second', 'third', 'first'])
    expect(state.saved().links[1]!.name).toBe('Changed in another tab')
    expect(state.saved().links[0]!.listId).toBe('work')
    expect(document.activeElement).toBe(view.get('[data-favourite-id="second"]').element)
    expect(view.get('.cl-quick-status').text()).toContain('position 1 of 3')

    drag(view.get('[data-favourite-id="second"]').element, 'dragstart', dataTransfer)
    const last = tile(view, 'first')
    drag(last.element, 'dragover', dataTransfer, 170)
    drag(last.element, 'drop', dataTransfer, 170)
    await flushPromises()
    expect(state.saved().favouriteIds).toEqual(['third', 'first', 'second'])
  })

  it('supports dragging to the end, rejects external and self drops, and cancels with Escape or dragend', async () => {
    const state = setup()
    const view = state.open()
    await flushPromises()
    const dataTransfer = transfer()
    const destination = tile(view, 'first')
    expect(drag(destination.element, 'dragover', dataTransfer).defaultPrevented).toBe(false)
    drag(destination.element, 'drop', dataTransfer)
    expect(state.write).not.toHaveBeenCalled()

    const source = view.get('[data-favourite-id="third"]')
    drag(source.element, 'dragstart', dataTransfer)
    const self = tile(view, 'third')
    expect(drag(self.element, 'dragover', dataTransfer, 110).defaultPrevented).toBe(false)
    drag(self.element, 'drop', dataTransfer, 110)
    expect(state.write).not.toHaveBeenCalled()

    drag(source.element, 'dragstart', dataTransfer)
    drag(destination.element, 'dragover', dataTransfer, 110)
    await source.trigger('keydown', { key: 'Escape' })
    drag(destination.element, 'drop', dataTransfer, 110)
    expect(state.write).not.toHaveBeenCalled()
    drag(source.element, 'dragstart', dataTransfer)
    drag(source.element, 'dragend', dataTransfer)
    drag(destination.element, 'drop', dataTransfer, 110)
    expect(state.write).not.toHaveBeenCalled()

    drag(source.element, 'dragstart', dataTransfer)
    drag(view.get('.cl-quick-tiles').element, 'dragover', dataTransfer)
    drag(view.get('.cl-quick-tiles').element, 'drop', dataTransfer)
    await flushPromises()
    expect(state.saved().favouriteIds).toEqual(['first', 'second', 'third'])
  })

  it('supports keyboard reordering without visible options or writes at the order boundaries', async () => {
    const state = setup()
    const view = state.open()
    await flushPromises()
    const first = view.get('[data-favourite-id="third"]')
    expect(first.attributes('aria-keyshortcuts')).toBe('Alt+ArrowLeft Alt+ArrowRight')
    await first.trigger('keydown', { key: 'ArrowRight' })
    await first.trigger('keydown', { key: 'ArrowRight', altKey: true, isComposing: true })
    expect(state.write).not.toHaveBeenCalled()
    await first.trigger('keydown', { key: 'ArrowLeft', altKey: true })
    expect(state.write).not.toHaveBeenCalled()
    await first.trigger('keydown', { key: 'ArrowRight', altKey: true })
    expect(state.saved().favouriteIds).toEqual(['first', 'third', 'second'])
    await view.get('[data-favourite-id="first"]').trigger('keydown', { key: 'ArrowRight', altKey: true })
    expect(state.saved().favouriteIds).toEqual(['third', 'first', 'second'])
    await view.get('[data-favourite-id="first"]').trigger('keydown', { key: 'ArrowLeft', altKey: true })
    expect(state.saved().favouriteIds).toEqual(['first', 'third', 'second'])
    const writes = state.write.mock.calls.length
    await view.get('[data-favourite-id="second"]').trigger('keydown', { key: 'ArrowRight', altKey: true })
    expect(state.write).toHaveBeenCalledTimes(writes)
    expect(view.find('button').exists()).toBe(false)
  })

  it('retains current favourites when a dragged source or destination was removed in another tab', async () => {
    const state = setup()
    const view = state.open()
    await flushPromises()
    const dataTransfer = transfer()
    const destination = tile(view, 'first')
    drag(view.get('[data-favourite-id="third"]').element, 'dragstart', dataTransfer)
    drag(destination.element, 'dragover', dataTransfer, 110)
    const latest = state.saved()
    latest.favouriteIds = ['third', 'second']
    state.update(latest, false)
    drag(destination.element, 'drop', dataTransfer, 110)
    await flushPromises()
    expect(state.write).not.toHaveBeenCalled()
    expect(view.get('[role="alert"]').text()).toContain('removed from favourites')
    expect(state.saved().favouriteIds).toEqual(['third', 'second'])

    state.update(savedLinks())
    await flushPromises()
    const target = tile(view, 'first')
    drag(view.get('[data-favourite-id="third"]').element, 'dragstart', dataTransfer)
    drag(target.element, 'dragover', dataTransfer, 110)
    const missingSource = state.saved()
    missingSource.favouriteIds = ['first', 'second']
    state.update(missingSource, false)
    drag(target.element, 'drop', dataTransfer, 110)
    await flushPromises()
    expect(state.write).not.toHaveBeenCalled()
    expect(view.get('[role="alert"]').text()).toContain('removed in another tab')
  })

  it('updates from shared storage and retains unsupported payloads without offering stale links', async () => {
    const state = setup()
    const view = state.open()
    await flushPromises()
    const next = state.saved()
    next.favouriteIds = ['first']
    next.links[0]!.name = 'Updated favourite'
    state.update(next)
    await flushPromises()
    expect(order(view)).toEqual(['first'])
    expect(view.get('.cl-quick-name').text()).toBe('Updated favourite')
    expect(view.get('[data-favourite-id="first"]').attributes('draggable')).toBe('false')

    const unsupported = { version: 99, links: [], lists: [], privateData: 'retain' }
    state.update(unsupported)
    await flushPromises()
    expect(view.find('[data-favourite-id]').exists()).toBe(false)
    expect(view.get('[role="alert"]').text()).toContain('retained')
    expect(state.raw()).toEqual(unsupported)
    expect(state.write).not.toHaveBeenCalled()
  })

  it('shows a quiet empty state and stops subscriptions and details on abort', async () => {
    const state = setup(emptyCollection())
    const view = state.open()
    await flushPromises()
    expect(view.text()).toContain('Favourite links in Links')
    expect(view.find('button').exists()).toBe(false)
    state.controller.abort()
    expect(state.unsubscribe).toHaveBeenCalledOnce()
    state.update(savedLinks())
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(view.find('[data-favourite-id]').exists()).toBe(false)
    view.unmount()
    wrapper = undefined
    expect(state.unsubscribe).toHaveBeenCalledOnce()
  })

  it('ignores late page details after the widget is closed and keeps links usable on detail failures', async () => {
    browser.pageDetailsAccess.mockResolvedValue('available')
    let deliver: ((value: { title: string; faviconUrl: null }) => void) | undefined
    browser.readPageDetails.mockImplementation(() => new Promise(resolve => { deliver = resolve }))
    const state = setup({ ...savedLinks(), favouriteIds: ['second'] })
    const view = state.open()
    await flushPromises()
    const signal = browser.readPageDetails.mock.calls[0]![1] as AbortSignal
    state.controller.abort()
    expect(signal.aborted).toBe(true)
    deliver?.({ title: 'Too late', faviconUrl: null })
    await flushPromises()
    expect(view.get('.cl-quick-name').text()).toBe('https://example.com/second')
    view.unmount()
    wrapper = undefined

    browser.readPageDetails.mockRejectedValue(new Error('private browser error'))
    const failed = setup({ ...savedLinks(), favouriteIds: ['second'] })
    const failureView = failed.open()
    await flushPromises()
    expect(failureView.get('[data-favourite-id="second"]').attributes('href')).toBe('https://example.com/second')
    expect(failureView.text()).toContain('Some page icons could not be read')
    expect(failureView.text()).not.toContain('private browser error')
  })
})
