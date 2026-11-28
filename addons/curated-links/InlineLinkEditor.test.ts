import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import InlineLinkEditor from './InlineLinkEditor.vue'

let wrapper: VueWrapper | undefined
afterEach(() => { wrapper?.unmount(); wrapper = undefined })

describe('inline link input', () => {
  it('focuses a labelled input in place and describes its keyboard actions', () => {
    wrapper = mount(InlineLinkEditor, { props: { label: 'Add link to Work', describedBy: 'validation' }, attachTo: document.body })
    const input = wrapper.get('input')
    expect(document.activeElement).toBe(input.element)
    expect(input.attributes('aria-label')).toBe('Add link to Work')
    const descriptions = input.attributes('aria-describedby')!.split(' ')
    expect(descriptions).toContain('validation')
    expect(document.getElementById(descriptions[0]!)?.textContent).toBe('Enter to save · Escape to cancel')
  })

  it('sends the typed address to its parent for validation without clearing the draft', async () => {
    wrapper = mount(InlineLinkEditor, { props: { label: 'Add link' } })
    const input = wrapper.get('input')
    await input.setValue('unfinished address')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('save')).toEqual([['unfinished address']])
    expect((input.element as HTMLInputElement).value).toBe('unfinished address')
    await input.setValue('https://example.com/reference')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('save')?.[1]).toEqual(['https://example.com/reference'])
    await input.trigger('blur')
    expect(wrapper.emitted('save')).toHaveLength(2)
  })

  it('accepts an inline list name with the list name limit', async () => {
    wrapper = mount(InlineLinkEditor, { props: { label: 'New list in Work', kind: 'list' } })
    const input = wrapper.get('input')
    expect(input.attributes()).toMatchObject({ placeholder: 'List name', maxlength: '100', 'aria-label': 'New list in Work' })
    await input.setValue('Reading list')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('save')).toEqual([['Reading list']])
  })

  it('shares a draft with the parent so it survives remounting in another list', async () => {
    let draft = 'https://example.com/'
    wrapper = mount(InlineLinkEditor, {
      props: {
        label: 'Add link to Work', modelValue: draft,
        'onUpdate:modelValue': (value: string) => { draft = value },
      },
    })
    await wrapper.get('input').setValue('https://example.com/reference')
    expect(draft).toBe('https://example.com/reference')
    wrapper.unmount()
    wrapper = mount(InlineLinkEditor, { props: { label: 'Add quick link', modelValue: draft } })
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe(draft)
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('save')).toEqual([[draft]])
  })

  it('cancels with Escape while keeping the event away from the drawer', async () => {
    const outside = vi.fn()
    wrapper = mount(InlineLinkEditor, { props: { label: 'Add link' }, attachTo: document.body })
    document.body.addEventListener('keydown', outside)
    try {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      wrapper.get('input').element.dispatchEvent(event)
      expect(wrapper.emitted('cancel')).toEqual([[]])
      expect(wrapper.emitted('save')).toBeUndefined()
      expect(event.defaultPrevented).toBe(true)
      expect(outside).not.toHaveBeenCalled()
    } finally {
      document.body.removeEventListener('keydown', outside)
    }
  })

  it('keeps composition confirmation and cancellation from saving or abandoning a draft', async () => {
    wrapper = mount(InlineLinkEditor, { props: { label: 'Add link' } })
    const input = wrapper.get('input')
    await input.setValue('https://example.com/')
    await input.trigger('compositionstart')
    await input.trigger('keydown', { key: 'Enter', isComposing: true })
    await wrapper.get('form').trigger('submit')
    await input.trigger('keydown', { key: 'Escape', isComposing: true })
    expect(wrapper.emitted('save')).toBeUndefined()
    expect(wrapper.emitted('cancel')).toBeUndefined()
    await input.trigger('compositionend')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('save')).toEqual([['https://example.com/']])
  })
})
