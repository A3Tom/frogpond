import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ShortcutInput from '../src/components/ShortcutInput.vue'

let wrapper: VueWrapper | undefined
afterEach(() => { wrapper?.unmount(); wrapper = undefined; document.body.replaceChildren() })

describe('shortcut input', () => {
  it('records a plain number only after Enter confirms, and can return to automatic', async () => {
    wrapper = mount(ShortcutInput, {
      props: {
        id: 'links-hotkey', pluginName: 'Links', shortcut: '1', automatic: true, defaultShortcut: '1',
        onUpdate: value => wrapper!.setProps({ shortcut: value, automatic: false }),
      },
    })
    expect(wrapper.get('input').attributes('title')).toBe('Automatic shortcut')
    expect(wrapper.find('.shortcut-note').exists()).toBe(false)
    expect(wrapper.get('[aria-label="Record Links keyboard shortcut"]').text()).toBe('')
    expect(wrapper.get('[aria-label="Record Links keyboard shortcut"]').find('svg').exists()).toBe(true)
    await wrapper.get('[aria-label="Record Links keyboard shortcut"]').trigger('click')
    const input = wrapper.get<HTMLInputElement>('input')
    await input.trigger('keydown', { key: '3', code: 'Digit3' })
    expect(input.element.value).toBe('3')
    expect(wrapper.emitted('update')).toBeUndefined()
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update')).toEqual([['3']])
    expect(input.element.readOnly).toBe(false)
    expect(wrapper.get('input').attributes('title')).toBe('Custom shortcut')
    await wrapper.get('[aria-label="Reset Links keyboard shortcut to automatic"]').trigger('click')
    expect(wrapper.emitted('reset')).toEqual([[]])
  })

  it('accepts a typed plain key, keeps empty as disabled, and rejects reserved navigation keys', async () => {
    wrapper = mount(ShortcutInput, {
      props: { id: 'links-hotkey', pluginName: 'Links', shortcut: '1', automatic: false, defaultShortcut: '1' },
    })
    const input = wrapper.get<HTMLInputElement>('input')
    await input.setValue('k')
    expect(wrapper.emitted('update')).toEqual([['K']])
    await input.setValue('Escape')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(wrapper.emitted('update')).toHaveLength(1)
    await input.setValue('')
    expect(input.attributes('aria-invalid')).toBe('false')
    expect(wrapper.emitted('update')).toEqual([['K'], ['']])
  })

  it('cancels a recorded number without changing the current shortcut', async () => {
    wrapper = mount(ShortcutInput, { props: { id: 'links-hotkey', pluginName: 'Links', shortcut: 'Ctrl+K' } })
    await wrapper.get('[aria-label="Record Links keyboard shortcut"]').trigger('click')
    const input = wrapper.get<HTMLInputElement>('input')
    await input.trigger('keydown', { key: '2', code: 'Digit2' })
    await input.trigger('keydown', { key: 'Escape' })
    expect(input.element.value).toBe('Ctrl+K')
    expect(input.element.readOnly).toBe(false)
    expect(wrapper.emitted('update')).toBeUndefined()
  })

  it('keeps automatic shortcut conflicts in the tooltip', () => {
    wrapper = mount(ShortcutInput, {
      props: { id: 'links-hotkey', pluginName: 'Links', shortcut: '', automatic: true, defaultShortcut: '2' },
    })
    expect(wrapper.get('input').attributes('title')).toBe('Automatic shortcut 2 is in use')
    expect(wrapper.find('.shortcut-note').exists()).toBe(false)
  })

  it('keeps the clicked recorder button mounted and captures keys even when that button retains focus', async () => {
    wrapper = mount(ShortcutInput, {
      attachTo: document.body,
      props: {
        id: 'links-hotkey', pluginName: 'Links', shortcut: 'Ctrl+K',
        onUpdate: value => wrapper!.setProps({ shortcut: value }),
      },
    })
    const record = wrapper.get<HTMLButtonElement>('[aria-label="Record Links keyboard shortcut"]')
    record.element.focus()
    await record.trigger('click')
    const active = wrapper.get<HTMLButtonElement>('[aria-label="Cancel recording Links keyboard shortcut"]')
    expect(active.element).toBe(record.element)
    expect(active.element.getAttribute('aria-pressed')).toBe('true')
    // Capture must work if the browser leaves focus on the icon rather than the field.
    active.element.focus()
    const combo = new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, bubbles: true, cancelable: true })
    active.element.dispatchEvent(combo)
    await flushPromises()
    const input = wrapper.get<HTMLInputElement>('input')
    expect(input.element.readOnly).toBe(true)
    expect(input.element.value).toBe('Ctrl+Space')
    expect(combo.defaultPrevented).toBe(true)
    expect(wrapper.emitted('update')).toBeUndefined()
    // Enter confirms the captured combo even if Ctrl has not been released.
    active.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }))
    await flushPromises()
    expect(wrapper.emitted('update')).toEqual([['Ctrl+Space']])
    expect(input.element.readOnly).toBe(false)
    expect(wrapper.get('[aria-label="Record Links keyboard shortcut"]').element).toBe(record.element)
  })

  it('ignores transient empty focus and cancels an active recording on an outside click', async () => {
    wrapper = mount(ShortcutInput, {
      attachTo: document.body,
      props: { id: 'links-hotkey', pluginName: 'Links', shortcut: 'Ctrl+K' },
    })
    await wrapper.get('[aria-label="Record Links keyboard shortcut"]').trigger('click')
    await wrapper.get('input').trigger('focusout', { relatedTarget: null })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, bubbles: true, cancelable: true }))
    await flushPromises()
    expect(wrapper.get<HTMLInputElement>('input').element.value).toBe('Ctrl+Space')
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flushPromises()
    expect(wrapper.get<HTMLInputElement>('input').element.readOnly).toBe(false)
    expect(wrapper.get<HTMLInputElement>('input').element.value).toBe('Ctrl+K')
    expect(wrapper.emitted('update')).toBeUndefined()
    const event = new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, cancelable: true })
    document.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })

  it('removes recording listeners when disposed', async () => {
    const update = vi.fn()
    wrapper = mount(ShortcutInput, {
      attachTo: document.body,
      props: { id: 'links-hotkey', pluginName: 'Links', shortcut: 'Ctrl+K', onUpdate: update },
    })
    await wrapper.get('[aria-label="Record Links keyboard shortcut"]').trigger('click')
    wrapper.unmount(); wrapper = undefined
    const event = new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, cancelable: true })
    document.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(update).not.toHaveBeenCalled()
  })
})
