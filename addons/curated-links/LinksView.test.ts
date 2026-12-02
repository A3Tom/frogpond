import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Json, PanelAction, PluginContext, ViewContext } from '../../src/plugins/sdk'
import type { PageDetails } from './browser'
import { emptyCollection, readCollection, type LinkCollection } from './model'

const browser = vi.hoisted(() => ({
  pageDetailsAccess: vi.fn(), readPageDetails: vi.fn(), requestPageDetailsAccess: vi.fn(),
}))
vi.mock('./browser', () => browser)
import LinksView from './LinksView.vue'

let wrapper: VueWrapper | undefined
beforeEach(() => {
  browser.pageDetailsAccess.mockResolvedValue('disabled')
  browser.readPageDetails.mockResolvedValue({ title: '', faviconUrl: null })
  browser.requestPageDetailsAccess.mockResolvedValue(false)
})
afterEach(() => { wrapper?.unmount(); wrapper = undefined; document.body.replaceChildren() })

function setup(initial: Json = emptyCollection(), setPanelActions?: ViewContext['setPanelActions']) {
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
  const view: ViewContext = { kind: 'panel', signal: controller.signal, reportError: vi.fn(), setPanelActions }
  return {
    write, unsubscribe, view,
    saved: () => readCollection(saved),
    update(value: Json, notifyChange = true) { saved = structuredClone(value); if (notifyChange) notify() },
    open() { wrapper = mount(LinksView, { props: { context, view }, attachTo: document.body }); return wrapper },
  }
}

function button(view: VueWrapper, text: string) {
  const found = view.findAll('button').find(element => element.text() === text)
  if (!found) throw new Error(`Button not found: ${text}`)
  return found
}
function field(view: VueWrapper, label: string) {
  const found = view.findAll('label').find(element => element.text().startsWith(label))
  if (!found) throw new Error(`Field not found: ${label}`)
  return found.get('input')
}
async function chooseCreation(view: VueWrapper, kind: 'New link' | 'New list', source = 'Add link or list') {
  await view.get(`button[aria-label="${source}"]`).trigger('click')
  const choice = view.get('.cl-add-choices').findAll('button').find(element => element.text() === kind)
  if (!choice) throw new Error(`Creation choice not found: ${kind}`)
  await choice.trigger('click')
}
async function createList(view: VueWrapper, name: string, parentId = '') {
  const parent = view.findAll('.cl-list-toggle').find(element => element.attributes('data-list-id') === parentId)
  if (parentId && !parent) throw new Error(`Parent list not found: ${parentId}`)
  const source = parent ? parent.attributes('aria-label')!.replace('Toggle list ', 'Add to ') : 'Add link or list'
  await chooseCreation(view, 'New list', source)
  await view.get('form.cl-inline-editor input').setValue(name)
  await view.get('form.cl-inline-editor').trigger('submit')
}

function savedLinks(): LinkCollection {
  return {
    version: 4,
    openInNewTab: true,
    entryOrder: ['quick', 'guide', 'work', 'docs', 'vue'],
    favouriteIds: [],
    lists: [
      { id: 'work', name: 'Work', parentId: null, collapsed: false },
      { id: 'docs', name: 'Docs', parentId: 'work', collapsed: false },
      { id: 'vue', name: 'Vue', parentId: 'docs', collapsed: false },
    ],
    links: [
      { id: 'quick', name: 'Start', url: 'https://example.com/', listId: null },
      { id: 'guide', name: 'Guide', url: 'https://vuejs.org/guide/', listId: 'docs' },
    ],
  }
}

function dragTransfer() {
  return { effectAllowed: 'none', dropEffect: 'none', clearData: vi.fn(), setData: vi.fn() }
}
function dispatchDrag(element: Element, type: string, dataTransfer = dragTransfer(), clientY = 0) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(event, { dataTransfer: { value: dataTransfer }, clientY: { value: clientY } })
  element.dispatchEvent(event)
  return event
}
function listHeading(view: VueWrapper, id: string) {
  const heading = view.findAll('.cl-list-heading').find(row => row.find(`[data-list-id="${id}"]`).exists())
  if (!heading) throw new Error(`List heading not found: ${id}`)
  return heading
}

function orderingLinks(): LinkCollection {
  const saved = savedLinks()
  saved.lists.push({ id: 'personal', name: 'Personal', parentId: null, collapsed: false })
  saved.links.push(
    { id: 'second', name: 'Second', url: 'https://example.org/second', listId: null },
    { id: 'guide2', name: 'Second guide', url: 'https://example.org/docs', listId: 'docs' },
  )
  saved.entryOrder = ['quick', 'work', 'docs', 'guide', 'vue', 'guide2', 'second', 'personal']
  return saved
}
function visibleOrder(view: VueWrapper) {
  return view.findAll('.cl-lists > li').map(row => {
    const list = row.find('[data-list-id]')
    return list.exists() ? list.attributes('data-list-id') : row.get('[data-link-id]').attributes('data-link-id')
  })
}
function dragTarget(view: VueWrapper, id: string) {
  const list = view.find(`[data-list-id="${id}"]`)
  const target = list.exists() ? listHeading(view, id) : view.get(`[data-link-id="${id}"]`)
  vi.spyOn(target.element, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 140, height: 40 } as DOMRect)
  return target
}
async function reorder(view: VueWrapper, sourceId: string, targetId: string, position: 'before' | 'after') {
  const list = view.find(`[data-list-id="${sourceId}"]`)
  const source = list.exists() ? list : view.get(`[data-link-id="${sourceId}"] a`)
  const transfer = dragTransfer()
  dispatchDrag(source.element, 'dragstart', transfer)
  const target = dragTarget(view, targetId)
  const clientY = position === 'before' ? 102 : 138
  const event = dispatchDrag(target.element, 'dragover', transfer, clientY)
  dispatchDrag(target.element, 'drop', transfer, clientY)
  await flushPromises()
  return event
}

describe('curated links drawer', () => {
  it('opens links in the chosen tab and retains the preference when managing links', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    await flushPromises()
    expect(view.findAll('a.cl-link').map(link => link.attributes('target'))).toEqual(['_blank', '_blank'])

    state.update({ ...state.saved(), openInNewTab: false })
    await flushPromises()
    expect(view.findAll('a.cl-link').map(link => link.attributes('target'))).toEqual(['_self', '_self'])
    await view.get('[aria-label="Favourite Start"]').trigger('click')
    expect(state.saved().openInNewTab).toBe(false)
    await view.get('[data-link-id="quick"] a').trigger('keydown', { key: 'F2' })
    await field(view, 'Display name').setValue('Renamed')
    await view.get('form.cl-edit-row').trigger('submit')
    expect(state.saved().openInNewTab).toBe(false)
    expect(view.get('[data-link-id="quick"] a').attributes('target')).toBe('_self')
    expect(state.write).toHaveBeenCalledTimes(2)

    state.update({ ...state.saved(), openInNewTab: true })
    await flushPromises()
    expect(view.findAll('a.cl-link').map(link => link.attributes('target'))).toEqual(['_blank', '_blank'])
  })

  it('refreshes page details through the header action, disables it while reading, and clears it on close', async () => {
    browser.pageDetailsAccess.mockResolvedValue('available')
    browser.readPageDetails.mockResolvedValue({ title: 'Original title', faviconUrl: null })
    let actions: PanelAction[] = []
    const setPanelActions = vi.fn((next: PanelAction[]) => { actions = next })
    const initial = { ...emptyCollection(), entryOrder: ['one'], links: [{ id: 'one', name: '', url: 'https://example.com/', listId: null }] }
    const state = setup(initial, setPanelActions)
    const view = state.open()
    await flushPromises()
    expect(actions).toEqual([expect.objectContaining({ id: 'refresh-page-details', label: 'Refresh page details', icon: 'refresh', disabled: false })])
    expect(view.find('[aria-label="Refresh page details"]').exists()).toBe(false)
    expect(view.text()).not.toContain('Refresh page details')
    expect(view.find('.cl-page-details').exists()).toBe(false)

    let deliver: (value: PageDetails) => void = () => {}
    browser.readPageDetails.mockReturnValueOnce(new Promise<PageDetails>(resolve => { deliver = resolve }))
    const action = actions[0]!
    const pending = action.onClick()
    await flushPromises()
    expect(actions[0]?.disabled).toBe(true)
    expect(view.text()).toContain('Reading page details…')
    expect(browser.readPageDetails).toHaveBeenCalledTimes(2)
    deliver({ title: 'Updated title', faviconUrl: null })
    await pending
    await flushPromises()
    expect(actions[0]?.disabled).toBe(false)
    expect(view.text()).toContain('Updated title')
    expect(state.write).not.toHaveBeenCalled()

    view.unmount()
    wrapper = undefined
    expect(actions).toEqual([])
    await action.onClick()
    expect(browser.readPageDetails).toHaveBeenCalledTimes(2)
  })

  it('updates the header action when permissions change and hides it for incompatible saved data', async () => {
    let actions: PanelAction[] = []
    const state = setup(savedLinks(), next => { actions = next })
    const view = state.open()
    await flushPromises()
    expect(actions).toEqual([])
    browser.pageDetailsAccess.mockResolvedValue('available')
    browser.requestPageDetailsAccess.mockResolvedValue(true)
    await button(view, 'Use browser page details').trigger('click')
    await flushPromises()
    expect(actions).toHaveLength(1)

    browser.pageDetailsAccess.mockResolvedValue('disabled')
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(actions).toEqual([])
    expect(button(view, 'Use browser page details').exists()).toBe(true)
    browser.pageDetailsAccess.mockResolvedValue('available')
    await button(view, 'Use browser page details').trigger('click')
    await flushPromises()
    expect(actions).toHaveLength(1)
    state.update({ version: 8, links: ['future payload'], lists: [] })
    await flushPromises()
    expect(actions).toEqual([])
    expect(state.write).not.toHaveBeenCalled()
  })

  it('retains an accessible refresh icon inside the view on older hosts', async () => {
    browser.pageDetailsAccess.mockResolvedValue('available')
    const view = setup(savedLinks()).open()
    await flushPromises()
    const refresh = view.get('[aria-label="Refresh page details"]')
    expect(refresh.text()).toBe('')
    expect(refresh.attributes('title')).toBe('Refresh page details')
    expect(refresh.find('svg[aria-hidden="true"]').exists()).toBe(true)
    browser.readPageDetails.mockClear()
    await refresh.trigger('click')
    await flushPromises()
    expect(browser.readPageDetails).toHaveBeenCalledTimes(2)
  })

  it('favourites links from any list without moving them, migrating legacy links on the first save', async () => {
    const { favouriteIds: _favourites, entryOrder: _order, ...legacy } = savedLinks()
    const state = setup({ ...legacy, version: 1 })
    const view = state.open()
    await flushPromises()
    expect(state.write).not.toHaveBeenCalled()
    await view.get('[aria-label="Favourite Guide"]').trigger('click')
    await view.get('[aria-label="Favourite Start"]').trigger('click')
    expect(state.saved()).toEqual({ ...savedLinks(), favouriteIds: ['guide', 'quick'] })
    expect(view.get('[aria-label="Favourite Guide"]').attributes('aria-pressed')).toBe('true')
    await view.get('[aria-label="Favourite Guide"]').trigger('click')
    expect(state.saved().favouriteIds).toEqual(['quick'])
    expect(state.saved().links).toEqual(legacy.links)
  })

  it('uses the latest favourites when saving and reflects widget or other-tab changes', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    state.update({ ...state.saved(), favouriteIds: ['guide'] }, false)
    await view.get('[aria-label="Favourite Start"]').trigger('click')
    expect(state.saved().favouriteIds).toEqual(['guide', 'quick'])
    state.update({ ...state.saved(), favouriteIds: ['quick'] })
    await flushPromises()
    expect(view.get('[aria-label="Favourite Guide"]').attributes('aria-pressed')).toBe('false')
    expect(view.get('[aria-label="Favourite Start"]').attributes('aria-pressed')).toBe('true')

    const current = state.saved()
    state.update({ ...current, entryOrder: current.entryOrder.filter(id => id !== 'guide'), links: current.links.filter(link => link.id !== 'guide') }, false)
    await view.get('[aria-label="Favourite Guide"]').trigger('click')
    expect(view.get('[role="alert"]').text()).toContain('removed in another tab')
    expect(state.saved().links.some(link => link.id === 'guide')).toBe(false)
  })

  it('preserves a widget reorder during an inline edit and removes a deleted link from favourites', async () => {
    const state = setup({ ...savedLinks(), favouriteIds: ['quick', 'guide'] })
    const view = state.open()
    expect(view.find('.cl-edit-button').exists()).toBe(false)
    await button(view, 'Manage').trigger('click')
    expect(view.find('[aria-label="Edit list Docs"]').exists()).toBe(true)
    await view.get('[aria-label="Edit Guide"]').trigger('click')
    await field(view, 'Display name').setValue('My guide')
    state.update({ ...state.saved(), favouriteIds: ['guide', 'quick'] })
    await view.get('form.cl-edit-row').trigger('submit')
    expect(state.saved().favouriteIds).toEqual(['guide', 'quick'])
    expect(view.get('[aria-label="Favourite My guide"]').attributes('aria-pressed')).toBe('true')
    await view.get('[aria-label="Edit My guide"]').trigger('click')
    await button(view, 'Delete link').trigger('click')
    expect(state.saved().favouriteIds).toEqual(['quick'])
    await button(view, 'Done').trigger('click')
    expect(view.find('.cl-edit-button').exists()).toBe(false)
  })

  it('adds an unnamed quick link with its URL and placeholder, then edits its display name', async () => {
    const state = setup()
    const view = state.open()
    await flushPromises()
    await chooseCreation(view, 'New link')
    const input = view.get('input[aria-label="New link in Quick links"]')
    expect(document.activeElement).toBe(input.element)
    await input.setValue('example.com')
    await view.get('form.cl-inline-editor').trigger('submit')
    expect(state.saved().links).toEqual([{ id: expect.any(String), name: '', url: 'https://example.com/', listId: null }])
    expect(view.get('section[aria-label="Quick links"] .cl-name').text()).toBe('https://example.com/')
    expect(document.activeElement).toBe(view.get('a[href="https://example.com/"]').element)
    expect(view.find('.cl-placeholder').exists()).toBe(true)
    expect(view.find('img').exists()).toBe(false)

    await button(view, 'Manage').trigger('click')
    await view.get('button[aria-label="Edit https://example.com/"]').trigger('click')
    const editor = view.get('section[aria-label="Quick links"] li form.cl-edit-row')
    expect(editor.findAll('input').map(input => (input.element as HTMLInputElement).value)).toEqual(['', 'https://example.com/'])
    expect(document.activeElement).toBe(field(view, 'Display name').element)
    expect(view.find('a[href="https://example.com/"]').exists()).toBe(false)
    await field(view, 'Display name').setValue('My home')
    await field(view, 'Link address').setValue('example.com/home')
    await view.get('form').trigger('submit')
    expect(state.saved().links[0]!.name).toBe('My home')
    expect(state.saved().links[0]!.url).toBe('https://example.com/home')
    expect(view.get('.cl-name').text()).toBe('My home')
    expect(document.activeElement).toBe(view.get('a[href="https://example.com/home"]').element)
  })

  it('creates nested lists, adds a link directly inside its list, and moves it using the editor', async () => {
    const state = setup()
    const view = state.open()
    await createList(view, 'Work')
    const workId = state.saved().lists[0]!.id
    await createList(view, 'Docs', workId)
    const docsId = state.saved().lists[1]!.id
    expect(state.saved().lists[1]!.parentId).toBe(workId)

    await chooseCreation(view, 'New link', 'Add to Work / Docs')
    await view.get('input[aria-label="New link in Work / Docs"]').setValue('https://vuejs.org/')
    await view.get('form.cl-inline-editor').trigger('submit')
    expect(state.saved().links[0]!.listId).toBe(docsId)
    expect(view.find('section[aria-label="Quick links"]').exists()).toBe(false)

    await button(view, 'Manage').trigger('click')
    await view.get('button[aria-label="Edit https://vuejs.org/"]').trigger('click')
    await view.get('summary').trigger('click')
    expect(view.findAll('option').map(option => option.text())).toEqual(['Quick links', 'Work', 'Work / Docs'])
    await field(view, 'Display name').setValue('Vue guide')
    await view.get('select').setValue('')
    await view.get('form').trigger('submit')
    expect(state.saved().links[0]!.listId).toBeNull()
    expect(view.get('section[aria-label="Quick links"] .cl-name').text()).toBe('Vue guide')
  })

  it('expands a collapsed nested list and inserts its editor before the existing links', async () => {
    const initial = savedLinks()
    initial.lists[1]!.collapsed = true
    const state = setup(initial)
    const view = state.open()
    expect(view.find('a[href="https://vuejs.org/guide/"]').exists()).toBe(false)

    await chooseCreation(view, 'New link', 'Add to Work / Docs')
    const input = view.get('input[aria-label="New link in Work / Docs"]')
    expect(document.activeElement).toBe(input.element)
    expect(state.saved().lists[1]!.collapsed).toBe(false)
    const rows = view.get('.cl-lists').findAll('li')
    const editorIndex = rows.findIndex(row => row.find('form.cl-inline-editor').exists())
    const guideIndex = rows.findIndex(row => row.find('a[href="https://vuejs.org/guide/"]').exists())
    expect(editorIndex).toBeGreaterThan(-1)
    expect(editorIndex).toBeLessThan(guideIndex)

    await input.setValue('https://example.org/nested')
    await view.get('form.cl-inline-editor').trigger('submit')
    expect(state.saved().links.at(-1)).toMatchObject({ url: 'https://example.org/nested', listId: 'docs', name: '' })
    expect(view.find('form.cl-inline-editor').exists()).toBe(false)
  })

  it('creates a nested list from its parent’s plus and focuses the saved list', async () => {
    const initial = savedLinks()
    initial.lists[1]!.collapsed = true
    const state = setup(initial)
    const view = state.open()
    await chooseCreation(view, 'New list', 'Add to Work / Docs')
    expect(state.saved().lists.find(list => list.id === 'docs')!.collapsed).toBe(false)
    const input = view.get('input[aria-label="New list in Work / Docs"]')
    expect(document.activeElement).toBe(input.element)
    await input.setValue('API reference')
    await view.get('form.cl-inline-editor').trigger('submit')

    expect(state.saved().lists.at(-1)).toMatchObject({ name: 'API reference', parentId: 'docs', collapsed: false })
    expect(state.saved().links).toEqual(initial.links)
    expect(view.find('form.cl-inline-editor').exists()).toBe(false)
    expect(document.activeElement).toBe(button(view, 'API reference').element)
  })

  it('retains an empty list draft for correction and creates a top-level list from the root plus', async () => {
    const state = setup()
    const view = state.open()
    await chooseCreation(view, 'New list')
    const input = view.get('input[aria-label="New list at top level"]')
    await input.setValue('   ')
    await view.get('form.cl-inline-editor').trigger('submit')
    expect(view.get('.cl-inline-error[role="alert"]').text()).toContain('Give the list a name')
    expect((input.element as HTMLInputElement).value).toBe('   ')
    expect(state.write).not.toHaveBeenCalled()
    await input.setValue('Personal')
    await view.get('form.cl-inline-editor').trigger('submit')
    expect(state.saved().lists).toEqual([{ id: expect.any(String), name: 'Personal', parentId: null, collapsed: false }])
    expect(view.find('.cl-inline-error').exists()).toBe(false)
  })

  it('uses the Quick links plus to create a top-level list without moving quick links', async () => {
    const initial = savedLinks()
    const state = setup(initial)
    const view = state.open()
    await chooseCreation(view, 'New list', 'Add to Quick links')
    await view.get('input[aria-label="New list at top level"]').setValue('Reading')
    await view.get('form.cl-inline-editor').trigger('submit')
    expect(state.saved().lists.at(-1)).toMatchObject({ name: 'Reading', parentId: null })
    expect(state.saved().links).toEqual(initial.links)
  })

  it('cancels the creation chooser with Escape and restores its plus button', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    const add = view.get('button[aria-label="Add to Work / Docs"]')
    await add.trigger('click')
    const choices = view.get('.cl-add-choices')
    expect(choices.findAll('button').map(choice => choice.text())).toEqual(['New link', 'New list'])
    expect(document.activeElement).toBe(choices.get('button').element)
    const escaped = vi.fn()
    view.element.addEventListener('keydown', escaped)
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    choices.get('button').element.dispatchEvent(event)
    await flushPromises()
    expect(event.defaultPrevented).toBe(true)
    expect(escaped).not.toHaveBeenCalled()
    expect(view.find('.cl-add-choices').exists()).toBe(false)
    expect(document.activeElement).toBe(add.element)
    expect(state.write).not.toHaveBeenCalled()
  })

  it.each(['link', 'list'] as const)('cancels an inline %s with Escape, keeps the event inside the drawer, and restores focus', async kind => {
    const state = setup(savedLinks())
    const view = state.open()
    const add = view.get('button[aria-label="Add to Work / Docs"]')
    await chooseCreation(view, kind === 'link' ? 'New link' : 'New list', 'Add to Work / Docs')
    const input = view.get(`input[aria-label="New ${kind} in Work / Docs"]`)
    await input.setValue(kind === 'link' ? 'example.org/unsaved' : 'Unsaved list')
    const escaped = vi.fn()
    view.element.addEventListener('keydown', escaped)
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    input.element.dispatchEvent(event)
    await flushPromises()

    expect(event.defaultPrevented).toBe(true)
    expect(escaped).not.toHaveBeenCalled()
    expect(view.find('form.cl-inline-editor').exists()).toBe(false)
    expect(document.activeElement).toBe(add.element)
    expect(state.write).not.toHaveBeenCalled()
  })

  it('retains an invalid inline draft for correction instead of saving or dismissing it', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    await chooseCreation(view, 'New link', 'Add to Work')
    const input = view.get('input[aria-label="New link in Work"]')
    await input.setValue('javascript:alert(1)')
    await view.get('form.cl-inline-editor').trigger('submit')
    expect(view.get('.cl-inline-error[role="alert"]').text()).toMatch(/HTTP|HTTPS|address/)
    expect((input.element as HTMLInputElement).value).toBe('javascript:alert(1)')
    expect(state.write).not.toHaveBeenCalled()

    await input.setValue('example.org/fixed')
    await view.get('form.cl-inline-editor').trigger('submit')
    expect(state.saved().links.at(-1)).toMatchObject({ url: 'https://example.org/fixed', listId: 'work' })
    expect(view.find('.cl-inline-error').exists()).toBe(false)
  })

  it.each(['link', 'list'] as const)('keeps the %s draft and other-tab changes if its destination list is removed elsewhere', async kind => {
    const state = setup(savedLinks())
    const view = state.open()
    await chooseCreation(view, kind === 'link' ? 'New link' : 'New list', 'Add to Work / Docs / Vue')
    const input = view.get(`input[aria-label="New ${kind} in Work / Docs / Vue"]`)
    const draft = kind === 'link' ? 'https://example.org/new' : 'New child list'
    await input.setValue(draft)
    const changed = state.saved()
    changed.lists = changed.lists.filter(list => list.id !== 'vue')
    changed.links.push({ id: 'external', name: 'Added elsewhere', url: 'https://example.org/external', listId: null })
    changed.entryOrder = [...changed.entryOrder.filter(id => id !== 'vue'), 'external']
    state.update(changed)
    await flushPromises()
    await view.get('form.cl-inline-editor').trigger('submit')

    expect(view.get('.cl-inline-error[role="alert"]').text()).toMatch(/removed|existing list/i)
    expect((view.get('form.cl-inline-editor input').element as HTMLInputElement).value).toBe(draft)
    expect(state.saved().links.map(link => link.id)).toEqual(['quick', 'guide', 'external'])
    expect(state.saved().lists.map(list => list.id)).toEqual(['work', 'docs'])
    expect(state.write).not.toHaveBeenCalled()
  })

  it('replaces an unfinished inline draft without saving it when another list is chosen', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    await chooseCreation(view, 'New link', 'Add to Work')
    await view.get('form.cl-inline-editor input').setValue('https://example.org/discarded')
    await view.get('form.cl-inline-editor input').trigger('blur')
    expect(state.write).not.toHaveBeenCalled()
    await chooseCreation(view, 'New link', 'Add to Work / Docs')
    expect(view.findAll('form.cl-inline-editor')).toHaveLength(1)
    const input = view.get('input[aria-label="New link in Work / Docs"]')
    expect((input.element as HTMLInputElement).value).toBe('')
    await input.setValue('https://example.org/kept')
    await view.get('form.cl-inline-editor').trigger('submit')
    expect(state.saved().links.at(-1)).toMatchObject({ url: 'https://example.org/kept', listId: 'docs' })
    expect(state.saved().links.some(link => link.url === 'https://example.org/discarded')).toBe(false)
  })

  it('saves collapsed hierarchy state and restores it after reopening', async () => {
    const state = setup(savedLinks())
    let view = state.open()
    await button(view, 'Work').trigger('click')
    expect(state.saved().lists[0]!.collapsed).toBe(true)
    expect(button(view, 'Work').attributes('aria-expanded')).toBe('false')
    expect(view.findAll('.cl-name').map(row => row.text())).toEqual(['Start'])
    expect(view.findAll('.cl-list-toggle').map(row => row.text())).toEqual(['Work'])
    view.unmount()
    wrapper = undefined
    view = state.open()
    expect(button(view, 'Work').attributes('aria-expanded')).toBe('false')
    await button(view, 'Work').trigger('click')
    expect(view.findAll('.cl-list-toggle').map(row => row.text())).toEqual(['Work', 'Docs', 'Vue'])
    expect(view.findAll('.cl-name').map(row => row.text())).toEqual(['Start', 'Guide'])
  })

  it('deletes a list while keeping and promoting its links and nested lists', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    await button(view, 'Manage').trigger('click')
    await view.get('button[aria-label="Edit list Docs"]').trigger('click')
    await view.get('summary').trigger('click')
    expect(view.findAll('option').map(option => option.text())).toEqual(['Top level', 'Work'])
    await button(view, 'Delete list').trigger('click')
    const saved = state.saved()
    expect(saved.lists.map(list => list.id)).toEqual(['work', 'vue'])
    expect(saved.lists[1]!.parentId).toBe('work')
    expect(saved.links.find(link => link.id === 'guide')!.listId).toBe('work')
    expect(view.findAll('.cl-name').map(row => row.text())).toEqual(['Start', 'Guide'])
    expect(view.findAll('.cl-list-toggle').map(row => row.text())).toEqual(['Work', 'Vue'])
    expect(document.activeElement).toBe(button(view, 'Work').element)
  })

  it('renames a collapsed list in its heading using F2 and Enter, preserving its contents and collapse choice', async () => {
    const initial = savedLinks()
    initial.lists[1]!.collapsed = true
    const state = setup(initial)
    const view = state.open()
    await view.get('[data-list-id="docs"]').trigger('keydown', { key: 'F2' })
    const row = view.findAll('.cl-lists > li').find(row => row.find('form.cl-edit-row').exists())!
    expect(row.findAll('input')).toHaveLength(1)
    expect(row.find('a').exists()).toBe(false)
    const name = field(view, 'List name')
    expect(document.activeElement).toBe(name.element)
    await name.setValue('References')
    await name.trigger('keydown', { key: 'Enter' })
    expect(state.saved().lists[1]).toEqual({ ...initial.lists[1], name: 'References' })
    expect(state.saved().links).toEqual(initial.links)
    expect(document.activeElement).toBe(view.get('[data-list-id="docs"]').element)
    expect(view.get('[data-list-id="docs"]').attributes('aria-expanded')).toBe('false')
    expect(view.find('a[href="https://vuejs.org/guide/"]').exists()).toBe(false)
  })

  it.each(['link', 'list'] as const)('cancels an existing %s edit with Escape and restores the item without closing the drawer', async kind => {
    const initial = savedLinks()
    const state = setup(initial)
    const view = state.open()
    const selector = kind === 'link' ? 'a[href="https://vuejs.org/guide/"]' : '[data-list-id="docs"]'
    await view.get(selector).trigger('keydown', { key: 'F2' })
    const name = field(view, kind === 'link' ? 'Display name' : 'List name')
    await name.setValue('Unsaved rename')
    const outside = vi.fn()
    view.element.addEventListener('keydown', outside)
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    name.element.dispatchEvent(event)
    await flushPromises()
    expect(event.defaultPrevented).toBe(true)
    expect(outside).not.toHaveBeenCalled()
    expect(view.find('form.cl-edit-row').exists()).toBe(false)
    expect(document.activeElement).toBe(view.get(selector).element)
    expect(state.saved()).toEqual(initial)
    expect(state.write).not.toHaveBeenCalled()
  })

  it('retains both fields after an invalid edit and allows clearing a custom name', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    await view.get('a[href="https://example.com/"]').trigger('keydown', { key: 'F2' })
    await field(view, 'Display name').setValue('Unsaved name')
    await field(view, 'Link address').setValue('javascript:alert(1)')
    await field(view, 'Link address').trigger('keydown', { key: 'Enter' })
    expect(view.get('section[aria-label="Quick links"] [role="alert"]').text()).toMatch(/HTTP|HTTPS/)
    expect((field(view, 'Display name').element as HTMLInputElement).value).toBe('Unsaved name')
    expect((field(view, 'Link address').element as HTMLInputElement).value).toBe('javascript:alert(1)')
    expect(state.write).not.toHaveBeenCalled()
    await field(view, 'Display name').setValue('')
    await field(view, 'Link address').setValue('example.org/fixed')
    await field(view, 'Link address').trigger('keydown', { key: 'Enter' })
    expect(state.saved().links[0]).toMatchObject({ id: 'quick', name: '', url: 'https://example.org/fixed' })
    expect(view.get('section[aria-label="Quick links"] .cl-name').text()).toBe('https://example.org/fixed')
  })

  it('keeps a draft when another tab collapses its branch and preserves a concurrent move on save', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    await button(view, 'Manage').trigger('click')
    await view.get('button[aria-label="Edit Guide"]').trigger('click')
    await field(view, 'Display name').setValue('My guide')
    const changed = state.saved()
    changed.lists.find(list => list.id === 'work')!.collapsed = true
    changed.links.find(link => link.id === 'guide')!.listId = 'work'
    state.update(changed)
    await flushPromises()
    expect(view.findAll('form.cl-edit-row')).toHaveLength(1)
    expect((field(view, 'Display name').element as HTMLInputElement).value).toBe('My guide')
    await field(view, 'Display name').trigger('keydown', { key: 'Enter' })
    expect(state.saved().links.find(link => link.id === 'guide')).toMatchObject({ name: 'My guide', listId: 'work' })
    expect(state.saved().lists.find(list => list.id === 'work')!.collapsed).toBe(true)
    expect(view.find('form.cl-edit-row').exists()).toBe(false)
    expect(document.activeElement).toBe(view.get('[data-list-id="work"]').element)
  })

  it('retains an unsupported saved payload and blocks edits without writing', async () => {
    const state = setup({ version: 8, links: ['future payload'], lists: [] })
    const view = state.open()
    await flushPromises()
    expect(view.get('[role="alert"]').text()).toContain('Your data has been retained.')
    expect(view.find('form').exists()).toBe(false)
    expect(view.find('button').exists()).toBe(false)
    expect(state.write).not.toHaveBeenCalled()
  })

  it('preserves another tab’s additions during an edit and refuses to recreate a removed link', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    await button(view, 'Manage').trigger('click')
    await view.get('button[aria-label="Edit Start"]').trigger('click')
    const current = state.saved()
    state.update({ ...current, entryOrder: [...current.entryOrder, 'external'], links: [...current.links, { id: 'external', name: 'Added elsewhere', url: 'https://example.org/', listId: null }] })
    await field(view, 'Display name').setValue('Renamed here')
    await view.get('form').trigger('submit')
    expect(state.saved().links.map(link => link.name)).toEqual(['Renamed here', 'Guide', 'Added elsewhere'])

    await view.get('button[aria-label="Edit Renamed here"]').trigger('click')
    state.update({ ...state.saved(), entryOrder: state.saved().entryOrder.filter(id => id !== 'quick'), links: state.saved().links.filter(link => link.id !== 'quick') })
    await field(view, 'Display name').setValue('Attempted recreation')
    await view.get('form').trigger('submit')
    expect(view.get('[role="alert"]').text()).toContain('removed in another tab')
    expect(state.saved().links.map(link => link.id)).toEqual(['guide', 'external'])
    expect(state.write).toHaveBeenCalledOnce()
  })

  it('unsubscribes and aborts pending metadata, ignoring an old result after reopening', async () => {
    browser.pageDetailsAccess.mockResolvedValue('available')
    let deliver: (value: PageDetails) => void = () => {}
    browser.readPageDetails.mockReturnValueOnce(new Promise<PageDetails>(resolve => { deliver = resolve }))
    const initial = savedLinks()
    initial.links[0]!.name = ''
    const state = setup(initial)
    state.open()
    await flushPromises()
    const signal = browser.readPageDetails.mock.calls[0]![1] as AbortSignal
    expect(signal.aborted).toBe(false)
    wrapper!.unmount()
    wrapper = undefined
    expect(state.unsubscribe).toHaveBeenCalledOnce()
    expect(signal.aborted).toBe(true)

    browser.readPageDetails.mockResolvedValue({ title: 'Fresh title', faviconUrl: null })
    const next = state.open()
    await flushPromises()
    expect(next.text()).toContain('Fresh title')
    deliver({ title: 'Late old title', faviconUrl: null })
    await flushPromises()
    expect(next.text()).not.toContain('Late old title')
    expect(state.write).not.toHaveBeenCalled()
    expect(state.view.reportError).not.toHaveBeenCalled()
  })

  it('ignores a permission request that finishes after the drawer unmounts', async () => {
    let grant: (value: boolean) => void = () => {}
    browser.requestPageDetailsAccess.mockReturnValueOnce(new Promise<boolean>(resolve => { grant = resolve }))
    const state = setup(savedLinks())
    const view = state.open()
    await flushPromises()
    await button(view, 'Use browser page details').trigger('click')
    expect(browser.requestPageDetailsAccess).toHaveBeenCalledOnce()
    const readsBeforeUnmount = browser.pageDetailsAccess.mock.calls.length
    view.unmount()
    wrapper = undefined
    grant(true)
    await flushPromises()
    expect(browser.pageDetailsAccess).toHaveBeenCalledTimes(readsBeforeUnmount)
    expect(browser.readPageDetails).not.toHaveBeenCalled()
    expect(state.unsubscribe).toHaveBeenCalledOnce()
    expect(state.write).not.toHaveBeenCalled()
  })
})

describe('moving links and lists by drag and drop', () => {
  it('reorders root links in both directions among lists and retains the chosen order after reopening', async () => {
    const state = setup(orderingLinks())
    let view = state.open()
    expect(visibleOrder(view)).toEqual(['quick', 'work', 'docs', 'guide', 'vue', 'guide2', 'second', 'personal'])
    expect((await reorder(view, 'second', 'quick', 'before')).defaultPrevented).toBe(true)
    expect(visibleOrder(view)).toEqual(['second', 'quick', 'work', 'docs', 'guide', 'vue', 'guide2', 'personal'])
    await reorder(view, 'second', 'personal', 'after')
    expect(visibleOrder(view)).toEqual(['quick', 'work', 'docs', 'guide', 'vue', 'guide2', 'personal', 'second'])
    expect(state.saved().links.find(link => link.id === 'second')!.listId).toBeNull()
    expect(document.activeElement).toBe(view.get('[data-link-id="second"] a').element)
    expect(state.write).toHaveBeenCalledTimes(2)
    view.unmount()
    wrapper = undefined
    view = state.open()
    expect(visibleOrder(view)).toEqual(['quick', 'work', 'docs', 'guide', 'vue', 'guide2', 'personal', 'second'])
    expect(state.write).toHaveBeenCalledTimes(2)
  })

  it('places lists before and after mixed root entries while keeping whole branches together', async () => {
    const initial = orderingLinks()
    initial.favouriteIds = ['guide', 'quick']
    const state = setup(initial)
    const view = state.open()
    await reorder(view, 'personal', 'quick', 'before')
    expect(visibleOrder(view)).toEqual(['personal', 'quick', 'work', 'docs', 'guide', 'vue', 'guide2', 'second'])
    await reorder(view, 'work', 'second', 'after')
    expect(visibleOrder(view)).toEqual(['personal', 'quick', 'second', 'work', 'docs', 'guide', 'vue', 'guide2'])
    expect(state.saved().links).toEqual(initial.links)
    expect(state.saved().lists).toEqual(initial.lists)
    expect(state.saved().favouriteIds).toEqual(['guide', 'quick'])
    expect(document.activeElement).toBe(view.get('[data-list-id="work"]').element)
  })

  it('mixes nested links and lists in either order without changing their parent', async () => {
    const initial = orderingLinks()
    const state = setup(initial)
    const view = state.open()
    await reorder(view, 'vue', 'guide', 'before')
    expect(visibleOrder(view)).toEqual(['quick', 'work', 'docs', 'vue', 'guide', 'guide2', 'second', 'personal'])
    await reorder(view, 'guide2', 'vue', 'before')
    expect(visibleOrder(view)).toEqual(['quick', 'work', 'docs', 'guide2', 'vue', 'guide', 'second', 'personal'])
    await reorder(view, 'vue', 'guide', 'after')
    expect(visibleOrder(view)).toEqual(['quick', 'work', 'docs', 'guide2', 'guide', 'vue', 'second', 'personal'])
    expect(state.saved().links).toEqual(initial.links)
    expect(state.saved().lists).toEqual(initial.lists)
  })

  it('shows an insertion line after an expanded branch and places the item after all its descendants', async () => {
    const state = setup(orderingLinks())
    const view = state.open()
    const transfer = dragTransfer()
    dispatchDrag(view.get('[data-link-id="quick"] a').element, 'dragstart', transfer)
    const target = dragTarget(view, 'work')
    expect(dispatchDrag(target.element, 'dragover', transfer, 138).defaultPrevented).toBe(true)
    await flushPromises()
    const marker = view.get('.cl-lists > li.cl-insert-after')
    expect(marker.find('[data-link-id="guide2"]').exists()).toBe(true)
    expect(view.find('.cl-drop-active').exists()).toBe(false)
    dispatchDrag(target.element, 'drop', transfer, 138)
    await flushPromises()
    expect(visibleOrder(view)).toEqual(['work', 'docs', 'guide', 'vue', 'guide2', 'quick', 'second', 'personal'])
    expect(state.saved().links.find(link => link.id === 'quick')!.listId).toBeNull()
    expect(view.find('.cl-insert-after').exists()).toBe(false)
  })

  it('reparents an item at a precise position and preserves changes saved elsewhere during its drag', async () => {
    const state = setup(orderingLinks())
    const view = state.open()
    const transfer = dragTransfer()
    dispatchDrag(view.get('[data-link-id="quick"] a').element, 'dragstart', transfer)
    const target = dragTarget(view, 'guide')
    dispatchDrag(target.element, 'dragover', transfer, 138)
    const latest = state.saved()
    latest.links.find(link => link.id === 'quick')!.name = 'Renamed elsewhere'
    latest.favouriteIds = ['guide', 'quick']
    state.update(latest, false)
    dispatchDrag(target.element, 'drop', transfer, 138)
    await flushPromises()
    expect(visibleOrder(view)).toEqual(['work', 'docs', 'guide', 'quick', 'vue', 'guide2', 'second', 'personal'])
    expect(state.saved().links.find(link => link.id === 'quick')).toMatchObject({ name: 'Renamed elsewhere', listId: 'docs' })
    expect(state.saved().favouriteIds).toEqual(['guide', 'quick'])
    await reorder(view, 'docs', 'second', 'before')
    expect(visibleOrder(view)).toEqual(['work', 'docs', 'guide', 'quick', 'vue', 'guide2', 'second', 'personal'])
    expect(state.saved().lists.find(list => list.id === 'docs')!.parentId).toBeNull()
    expect(state.saved().lists.find(list => list.id === 'vue')!.parentId).toBe('docs')
    expect(state.saved().links.find(link => link.id === 'guide')!.listId).toBe('docs')
  })

  it('reorders mixed siblings with Alt+Up and Alt+Down, retaining focus and avoiding writes at boundaries', async () => {
    const state = setup(orderingLinks())
    const view = state.open()
    const quick = view.get('[data-link-id="quick"] a')
    expect(quick.attributes('aria-keyshortcuts')).toContain('Alt+ArrowUp')
    await quick.trigger('keydown', { key: 'ArrowDown' })
    await quick.trigger('keydown', { key: 'ArrowUp', altKey: true })
    await quick.trigger('keydown', { key: 'ArrowDown', altKey: true, isComposing: true })
    expect(state.write).not.toHaveBeenCalled()
    await quick.trigger('keydown', { key: 'ArrowDown', altKey: true })
    expect(visibleOrder(view)).toEqual(['work', 'docs', 'guide', 'vue', 'guide2', 'quick', 'second', 'personal'])
    expect(document.activeElement).toBe(view.get('[data-link-id="quick"] a').element)
    await view.get('[data-list-id="work"]').trigger('keydown', { key: 'ArrowDown', altKey: true })
    expect(visibleOrder(view)).toEqual(['quick', 'work', 'docs', 'guide', 'vue', 'guide2', 'second', 'personal'])
    await view.get('[data-list-id="work"]').trigger('keydown', { key: 'ArrowUp', altKey: true })
    expect(visibleOrder(view)).toEqual(['work', 'docs', 'guide', 'vue', 'guide2', 'quick', 'second', 'personal'])
    const writes = state.write.mock.calls.length
    await view.get('[data-list-id="personal"]').trigger('keydown', { key: 'ArrowDown', altKey: true })
    expect(state.write).toHaveBeenCalledTimes(writes)
  })

  it('rejects insertion into a source subtree and avoids saving unchanged adjacent positions', async () => {
    const initial = orderingLinks()
    const state = setup(initial)
    const view = state.open()
    expect((await reorder(view, 'work', 'guide', 'before')).defaultPrevented).toBe(false)
    expect((await reorder(view, 'docs', 'vue', 'after')).defaultPrevented).toBe(false)
    expect((await reorder(view, 'guide', 'guide', 'before')).defaultPrevented).toBe(false)
    await reorder(view, 'quick', 'work', 'before')
    await reorder(view, 'vue', 'guide', 'after')
    expect(state.saved()).toEqual(initial)
    expect(state.write).not.toHaveBeenCalled()
  })

  it('clears insertion feedback on Escape or dragend and ignores external entry drops', async () => {
    const state = setup(orderingLinks())
    const view = state.open()
    const transfer = dragTransfer()
    const source = view.get('[data-link-id="quick"] a')
    const target = dragTarget(view, 'second')
    expect(dispatchDrag(target.element, 'dragover', transfer, 138).defaultPrevented).toBe(false)
    dispatchDrag(target.element, 'drop', transfer, 138)
    for (const cancel of ['Escape', 'dragend']) {
      dispatchDrag(source.element, 'dragstart', transfer)
      dispatchDrag(target.element, 'dragover', transfer, 138)
      await flushPromises()
      expect(view.find('.cl-insert-after').exists()).toBe(true)
      if (cancel === 'Escape') await source.trigger('keydown', { key: 'Escape' })
      else dispatchDrag(source.element, 'dragend', transfer)
      await flushPromises()
      expect(view.find('.cl-insert-after').exists()).toBe(false)
      dispatchDrag(target.element, 'drop', transfer, 138)
    }
    expect(state.write).not.toHaveBeenCalled()
  })

  it.each(['removed', 'moved'] as const)('retains current data if an insertion anchor was %s in another tab', async change => {
    const state = setup(orderingLinks())
    const view = state.open()
    const transfer = dragTransfer()
    dispatchDrag(view.get('[data-link-id="quick"] a').element, 'dragstart', transfer)
    const target = dragTarget(view, 'guide')
    dispatchDrag(target.element, 'dragover', transfer, 102)
    const latest = state.saved()
    if (change === 'removed') {
      latest.links = latest.links.filter(link => link.id !== 'guide')
      latest.entryOrder = latest.entryOrder.filter(id => id !== 'guide')
    } else latest.links.find(link => link.id === 'guide')!.listId = null
    state.update(latest, false)
    dispatchDrag(target.element, 'drop', transfer, 102)
    await flushPromises()
    expect(state.write).not.toHaveBeenCalled()
    expect(state.saved()).toEqual(latest)
    expect(view.get('[role="alert"]').text()).toMatch(/removed|moved|destination|position/i)
    expect(view.find('.cl-insert-before').exists()).toBe(false)
  })

  it('moves a link into a collapsed list, preserving the latest saved metadata and expanding its destination', async () => {
    const initial = savedLinks()
    initial.lists.find(list => list.id === 'docs')!.collapsed = true
    const state = setup(initial)
    let view = state.open()
    const source = view.get('[data-link-id="quick"] a')
    expect(source.attributes('draggable')).toBe('true')
    const transfer = dragTransfer()
    dispatchDrag(source.element, 'dragstart', transfer)
    await flushPromises()
    expect(transfer.effectAllowed).toBe('move')
    expect(transfer.clearData).toHaveBeenCalledOnce()
    expect(transfer.setData).toHaveBeenCalledWith(expect.stringMatching(/^application\//), expect.any(String))

    const latest = state.saved()
    Object.assign(latest.links.find(link => link.id === 'quick')!, { name: 'Updated elsewhere', url: 'https://example.org/updated' })
    latest.links.push({ id: 'external', name: 'Added elsewhere', url: 'https://example.org/new', listId: null })
    latest.entryOrder.push('external')
    state.update(latest, false)
    const target = listHeading(view, 'docs')
    expect(dispatchDrag(target.element, 'dragover', transfer).defaultPrevented).toBe(true)
    await flushPromises()
    expect(transfer.dropEffect).toBe('move')
    expect(target.classes()).toContain('cl-drop-active')
    dispatchDrag(target.element, 'drop', transfer)
    await flushPromises()

    expect(state.saved().links.find(link => link.id === 'quick')).toEqual({ id: 'quick', name: 'Updated elsewhere', url: 'https://example.org/updated', listId: 'docs' })
    expect(state.saved().links.some(link => link.id === 'external')).toBe(true)
    expect(state.saved().lists.find(list => list.id === 'docs')!.collapsed).toBe(false)
    expect(state.write).toHaveBeenCalledOnce()
    expect(view.find('.cl-root-drop').exists()).toBe(false)
    view.unmount()
    wrapper = undefined
    view = state.open()
    expect(view.get('[data-link-id="quick"] .cl-name').text()).toBe('Updated elsewhere')
    expect(view.get('[data-list-id="docs"]').attributes('aria-expanded')).toBe('true')
  })

  it('moves a nested list with its whole subtree and leaves its links attached', async () => {
    const initial = savedLinks()
    initial.lists.push({ id: 'archive', name: 'Archive', parentId: null, collapsed: true })
    initial.entryOrder.push('archive')
    const state = setup(initial)
    const view = state.open()
    const source = view.get('[data-list-id="docs"]')
    expect(source.attributes('draggable')).toBe('true')
    const transfer = dragTransfer()
    dispatchDrag(source.element, 'dragstart', transfer)
    await flushPromises()
    const target = listHeading(view, 'archive')
    dispatchDrag(target.element, 'dragover', transfer)
    dispatchDrag(target.element, 'drop', transfer)
    await flushPromises()

    expect(state.saved().lists.find(list => list.id === 'docs')!.parentId).toBe('archive')
    expect(state.saved().lists.find(list => list.id === 'vue')!.parentId).toBe('docs')
    expect(state.saved().lists.find(list => list.id === 'archive')!.collapsed).toBe(false)
    expect(state.saved().links).toEqual(initial.links)
    expect(view.get('[data-list-id="docs"]').attributes('aria-label')).toBe('Toggle list Archive / Docs')
    expect(view.get('[data-link-id="guide"] .cl-name').text()).toBe('Guide')
    expect(state.write).toHaveBeenCalledOnce()
  })

  it('moves a link to Quick links and a nested list to the top level using the root targets', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    const transfer = dragTransfer()
    dispatchDrag(view.get('[data-link-id="guide"] a').element, 'dragstart', transfer)
    await flushPromises()
    expect(view.get('.cl-root-drop').text()).toContain('Move to Quick links')
    const quickLinks = view.get('.cl-quick-heading')
    expect(dispatchDrag(quickLinks.element, 'dragover', transfer).defaultPrevented).toBe(true)
    dispatchDrag(quickLinks.element, 'drop', transfer)
    await flushPromises()
    expect(state.saved().links.find(link => link.id === 'guide')!.listId).toBeNull()
    expect(view.find('section[aria-label="Quick links"] [data-link-id="guide"]').exists()).toBe(true)

    dispatchDrag(view.get('[data-list-id="docs"]').element, 'dragstart', transfer)
    await flushPromises()
    const root = view.get('.cl-root-drop')
    expect(root.text()).toContain('Move to top level')
    expect(dispatchDrag(root.element, 'dragover', transfer).defaultPrevented).toBe(true)
    await flushPromises()
    expect(root.classes()).toContain('cl-drop-active')
    dispatchDrag(root.element, 'drop', transfer)
    await flushPromises()
    expect(state.saved().lists.find(list => list.id === 'docs')!.parentId).toBeNull()
    expect(state.saved().lists.find(list => list.id === 'vue')!.parentId).toBe('docs')
    expect(view.find('.cl-root-drop').exists()).toBe(false)
    expect(state.write).toHaveBeenCalledTimes(2)
  })

  it('rejects drops onto the source, its descendants, or the existing parent without writing', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    for (const [sourceSelector, destination] of [
      ['[data-list-id="docs"]', 'docs'],
      ['[data-list-id="docs"]', 'vue'],
      ['[data-list-id="docs"]', 'work'],
      ['[data-link-id="guide"] a', 'docs'],
    ]) {
      const transfer = dragTransfer()
      dispatchDrag(view.get(sourceSelector!).element, 'dragstart', transfer)
      await flushPromises()
      const target = listHeading(view, destination!)
      expect(dispatchDrag(target.element, 'dragover', transfer).defaultPrevented).toBe(false)
      await flushPromises()
      expect(target.classes()).not.toContain('cl-drop-active')
      expect(transfer.dropEffect).not.toBe('move')
      dispatchDrag(target.element, 'drop', transfer)
      await flushPromises()
    }
    expect(state.saved()).toEqual(savedLinks())
    expect(state.write).not.toHaveBeenCalled()
  })

  it('ignores external drags and clears a cancelled internal drag without saving', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    const transfer = dragTransfer()
    const target = listHeading(view, 'docs')
    expect(dispatchDrag(target.element, 'dragover', transfer).defaultPrevented).toBe(false)
    dispatchDrag(target.element, 'drop', transfer)
    await flushPromises()
    expect(view.find('.cl-root-drop').exists()).toBe(false)

    const source = view.get('[data-link-id="quick"] a')
    dispatchDrag(source.element, 'dragstart', transfer)
    await flushPromises()
    dispatchDrag(target.element, 'dragover', transfer)
    await flushPromises()
    expect(target.classes()).toContain('cl-drop-active')
    dispatchDrag(source.element, 'dragend', transfer)
    await flushPromises()
    expect(view.find('.cl-root-drop').exists()).toBe(false)
    expect(view.find('.cl-drop-active').exists()).toBe(false)
    expect(state.write).not.toHaveBeenCalled()
  })

  it('reports a source removed after dragover without recreating it on drop', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    const transfer = dragTransfer()
    dispatchDrag(view.get('[data-link-id="quick"] a').element, 'dragstart', transfer)
    const target = listHeading(view, 'docs')
    dispatchDrag(target.element, 'dragover', transfer)
    const latest = state.saved()
    latest.links = latest.links.filter(link => link.id !== 'quick')
    latest.entryOrder = latest.entryOrder.filter(id => id !== 'quick')
    state.update(latest, false)
    dispatchDrag(target.element, 'drop', transfer)
    await flushPromises()

    expect(view.get('[role="alert"]').text()).toMatch(/removed|no longer/i)
    expect(state.saved()).toEqual(latest)
    expect(state.write).not.toHaveBeenCalled()
    expect(view.find('.cl-root-drop').exists()).toBe(false)
  })

  it('reports a destination removed after dragover and leaves the source in its current list', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    const transfer = dragTransfer()
    dispatchDrag(view.get('[data-link-id="quick"] a').element, 'dragstart', transfer)
    const target = listHeading(view, 'vue')
    dispatchDrag(target.element, 'dragover', transfer)
    const latest = state.saved()
    latest.lists = latest.lists.filter(list => list.id !== 'vue')
    latest.entryOrder = latest.entryOrder.filter(id => id !== 'vue')
    state.update(latest, false)
    dispatchDrag(target.element, 'drop', transfer)
    await flushPromises()

    expect(view.get('[role="alert"]').text()).toMatch(/removed|no longer|existing list/i)
    expect(state.saved()).toEqual(latest)
    expect(state.write).not.toHaveBeenCalled()
    expect(view.find('.cl-root-drop').exists()).toBe(false)
  })

  it('disables dragging while an edit or new-entry draft is open and retains those drafts', async () => {
    const state = setup(savedLinks())
    const view = state.open()
    await view.get('[data-link-id="quick"] a').trigger('keydown', { key: 'F2' })
    const name = field(view, 'Display name')
    await name.setValue('Unsaved display name')
    expect(view.get('[data-link-id="guide"] a').attributes('draggable')).toBe('false')
    expect(view.get('[data-list-id="docs"]').attributes('draggable')).toBe('false')
    dispatchDrag(view.get('[data-link-id="guide"] a').element, 'dragstart')
    await flushPromises()
    expect(view.find('.cl-root-drop').exists()).toBe(false)
    expect((name.element as HTMLInputElement).value).toBe('Unsaved display name')

    await view.get('button[aria-label="Cancel editing"]').trigger('click')
    await chooseCreation(view, 'New link', 'Add to Work')
    const draft = view.get('form.cl-inline-editor input')
    await draft.setValue('example.org/unsaved')
    expect(view.get('[data-link-id="guide"] a').attributes('draggable')).toBe('false')
    expect(view.get('[data-list-id="docs"]').attributes('draggable')).toBe('false')
    dispatchDrag(view.get('[data-list-id="docs"]').element, 'dragstart')
    await flushPromises()
    expect(view.find('.cl-root-drop').exists()).toBe(false)
    expect((draft.element as HTMLInputElement).value).toBe('example.org/unsaved')
    expect(state.write).not.toHaveBeenCalled()
  })
})
