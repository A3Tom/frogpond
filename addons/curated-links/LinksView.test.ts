import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Json, PluginContext, ViewContext } from '../../src/plugins/sdk'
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

function setup(initial: Json = emptyCollection()) {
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
  const view: ViewContext = { kind: 'panel', signal: controller.signal, reportError: vi.fn() }
  return {
    write, unsubscribe, view,
    saved: () => readCollection(saved),
    update(value: Json) { saved = structuredClone(value); notify() },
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
    version: 1,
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

describe('curated links drawer', () => {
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
    await field(view, 'Display name').setValue('My home')
    await view.get('form').trigger('submit')
    expect(state.saved().links[0]!.name).toBe('My home')
    expect(view.get('.cl-name').text()).toBe('My home')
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
    expect(view.findAll('option').map(option => option.text())).toEqual(['Top level', 'Work'])
    await button(view, 'Delete list').trigger('click')
    const saved = state.saved()
    expect(saved.lists.map(list => list.id)).toEqual(['work', 'vue'])
    expect(saved.lists[1]!.parentId).toBe('work')
    expect(saved.links.find(link => link.id === 'guide')!.listId).toBe('work')
    expect(view.findAll('.cl-name').map(row => row.text())).toEqual(['Start', 'Guide'])
    expect(view.findAll('.cl-list-toggle').map(row => row.text())).toEqual(['Work', 'Vue'])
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
    state.update({ ...current, links: [...current.links, { id: 'external', name: 'Added elsewhere', url: 'https://example.org/', listId: null }] })
    await field(view, 'Display name').setValue('Renamed here')
    await view.get('form').trigger('submit')
    expect(state.saved().links.map(link => link.name)).toEqual(['Renamed here', 'Guide', 'Added elsewhere'])

    await view.get('button[aria-label="Edit Renamed here"]').trigger('click')
    state.update({ ...state.saved(), links: state.saved().links.filter(link => link.id !== 'quick') })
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
