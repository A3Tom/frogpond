import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Json, PluginContext, ViewContext } from '../../src/plugins/sdk'
import { emptyCollection } from './model'
import SettingsView from './SettingsView.vue'

const wrappers: { unmount(): void }[] = []
afterEach(() => { for (const wrapper of wrappers.splice(0)) wrapper.unmount() })

function setup(initial: Json = emptyCollection()) {
  let saved = structuredClone(initial)
  const listeners = new Set<() => void>()
  const controller = new AbortController()
  const write = vi.fn((value: Json) => {
    saved = structuredClone(value)
    for (const listener of listeners) listener()
  })
  const context: PluginContext = {
    id: 'curated.links', signal: new AbortController().signal,
    storage: {
      read: <T extends Json>(_fallback: T): T => structuredClone(saved) as T,
      write,
      subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    },
    connections: { list: () => [], subscribe: () => () => {} },
    query: vi.fn(), openPanel: vi.fn(), reportError: vi.fn(),
  }
  const view: ViewContext = { kind: 'settings', signal: controller.signal, reportError: vi.fn() }
  const wrapper = mount(SettingsView, { props: { context, view } })
  wrappers.push(wrapper)
  return {
    wrapper, context, view, write, listeners, controller,
    saved: () => saved,
    replace(value: Json, notify = true) {
      saved = structuredClone(value)
      if (notify) for (const listener of listeners) listener()
    },
  }
}

describe('link opening settings', () => {
  it('defaults existing collections to new tabs without writing during a read', () => {
    const fixture = setup({ version: 3, links: [], lists: [], favouriteIds: [], entryOrder: [] })
    expect(fixture.wrapper.get('label').text()).toBe('Open links in a new tab')
    expect(fixture.wrapper.get('input').element).toHaveProperty('checked', true)
    expect(fixture.write).not.toHaveBeenCalled()
    expect(fixture.saved()).toEqual({ version: 3, links: [], lists: [], favouriteIds: [], entryOrder: [] })
  })

  it('saves both choices and reads the latest collection before changing the preference', async () => {
    const fixture = setup()
    const latest = {
      ...emptyCollection(),
      lists: [{ id: 'list', name: 'Other tab', parentId: null, collapsed: true }],
      links: [{ id: 'link', name: 'Keep this edit', url: 'https://example.com/', listId: 'list' }],
      favouriteIds: ['link'], entryOrder: ['list', 'link'],
    }
    fixture.replace(latest, false)
    await fixture.wrapper.get('input').setValue(false)
    expect(fixture.saved()).toEqual({ ...latest, openInNewTab: false })
    await fixture.wrapper.get('input').setValue(true)
    expect(fixture.saved()).toEqual(latest)
  })

  it('reflects changes from another open settings view', async () => {
    const fixture = setup()
    const other = mount(SettingsView, { props: { context: fixture.context, view: fixture.view } })
    wrappers.push(other)
    await fixture.wrapper.get('input').setValue(false)
    expect(other.get('input').element).toHaveProperty('checked', false)
    await other.get('input').setValue(true)
    expect(fixture.wrapper.get('input').element).toHaveProperty('checked', true)
  })

  it('retains unknown data, disables editing, and recovers after a valid storage update', async () => {
    const unsupported = { ...emptyCollection(), version: 5, privateData: 'retain' }
    const fixture = setup(unsupported)
    expect(fixture.wrapper.get('[role="alert"]').text()).toContain('Your data has been retained.')
    expect(fixture.wrapper.get('input').attributes('disabled')).toBeDefined()
    expect(fixture.saved()).toEqual(unsupported)
    expect(fixture.write).not.toHaveBeenCalled()
    fixture.replace({ ...emptyCollection(), openInNewTab: false })
    await nextTick()
    expect(fixture.wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(fixture.wrapper.get('input').attributes('disabled')).toBeUndefined()
    expect(fixture.wrapper.get('input').element).toHaveProperty('checked', false)
    await fixture.wrapper.get('input').setValue(true)
    expect(fixture.saved()).toEqual(emptyCollection())
  })

  it('rejects a newly unsupported record before saving and leaves it intact', async () => {
    const fixture = setup()
    const unsupported = { ...emptyCollection(), version: 5 }
    fixture.replace(unsupported, false)
    await fixture.wrapper.get('input').setValue(false)
    expect(fixture.saved()).toEqual(unsupported)
    expect(fixture.write).not.toHaveBeenCalled()
    expect(fixture.wrapper.get('input').attributes('disabled')).toBeDefined()
    expect(fixture.wrapper.get('[role="alert"]').text()).toContain('retained')
  })

  it('restores the saved checkbox after a write failure and allows a retry', async () => {
    const fixture = setup()
    fixture.write.mockImplementationOnce(() => { throw new Error('Storage is full.') })
    await fixture.wrapper.get('input').setValue(false)
    expect(fixture.wrapper.get('[role="alert"]').text()).toBe('Storage is full.')
    expect(fixture.wrapper.get('input').element).toHaveProperty('checked', true)
    expect(fixture.saved()).toEqual(emptyCollection())
    await fixture.wrapper.get('input').setValue(false)
    expect(fixture.wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(fixture.saved()).toEqual({ ...emptyCollection(), openInNewTab: false })
  })

  it('unsubscribes on abort and ignores late storage updates and changes', async () => {
    const fixture = setup()
    const receive = [...fixture.listeners][0]!
    fixture.controller.abort()
    expect(fixture.listeners.size).toBe(0)
    fixture.replace({ ...emptyCollection(), openInNewTab: false })
    receive()
    await nextTick()
    expect(fixture.wrapper.get('input').element).toHaveProperty('checked', true)
    await fixture.wrapper.get('input').setValue(false)
    expect(fixture.write).not.toHaveBeenCalled()
  })

  it('unsubscribes when unmounted and never subscribes an already aborted view', () => {
    const fixture = setup()
    fixture.wrapper.unmount()
    expect(fixture.listeners.size).toBe(0)
    fixture.controller.abort()
    const aborted = mount(SettingsView, { props: { context: fixture.context, view: fixture.view } })
    wrappers.push(aborted)
    expect(fixture.listeners.size).toBe(0)
    expect(fixture.write).not.toHaveBeenCalled()
  })
})
