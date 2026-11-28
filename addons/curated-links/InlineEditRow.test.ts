import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import InlineEditRow from './InlineEditRow.vue'

let wrapper: VueWrapper | undefined
afterEach(() => { wrapper?.unmount(); wrapper = undefined; document.body.replaceChildren() })

function open(kind: 'link' | 'list' = 'link', error = '') {
  wrapper = mount(InlineEditRow, {
    props: {
      kind, error, choices: [{ id: 'work', label: 'Work' }],
      name: 'My reference', url: 'https://example.com/reference', parentId: '',
    },
    attachTo: document.body,
  })
  return wrapper
}

function inputLabel(input: HTMLInputElement) {
  return input.getAttribute('aria-label') ?? input.labels?.[0]?.textContent?.trim()
}

describe('inline link and list editing', () => {
  it('edits the display name above its address and selects the name in place', async () => {
    const view = open()
    const inputs = view.findAll('input')
    expect(inputs.map(input => inputLabel(input.element))).toEqual(['Display name (optional)', 'Link address'])
    const name = inputs[0]!.element
    expect(document.activeElement).toBe(name)
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, 'My reference'.length])

    await inputs[0]!.setValue('Updated reference')
    await inputs[1]!.setValue('https://example.org/updated')
    expect(view.emitted('update:name')).toEqual([['Updated reference']])
    expect(view.emitted('update:url')).toEqual([['https://example.org/updated']])
    await inputs[0]!.trigger('blur')
    await inputs[1]!.trigger('blur')
    expect(view.emitted('save')).toBeUndefined()
  })

  it('keeps a list rename to one input with its parent and delete controls available', async () => {
    const view = open('list')
    const inputs = view.findAll('input')
    expect(inputs).toHaveLength(1)
    expect(inputLabel(inputs[0]!.element)).toBe('List name')
    expect(view.get('summary').text()).toBe('Move or delete')
    expect(view.get('select').element.labels?.[0]?.textContent).toContain('Parent list')
    await view.get('select').setValue('work')
    expect(view.emitted('update:parentId')).toEqual([['work']])
    const remove = view.findAll('button').find(button => button.text() === 'Delete list')!
    await remove.trigger('click')
    expect(view.emitted('delete')).toEqual([[]])
  })

  it.each([0, 1])('saves with Enter from link field %s and cancels with Escape inside the drawer', async index => {
    const outside = vi.fn()
    const view = open()
    const input = view.findAll('input')[index]!
    await input.trigger('keydown', { key: 'Enter' })
    expect(view.emitted('save')).toEqual([[]])
    document.body.addEventListener('keydown', outside)
    try {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      input.element.dispatchEvent(event)
      expect(view.emitted('cancel')).toEqual([[]])
      expect(event.defaultPrevented).toBe(true)
      expect(outside).not.toHaveBeenCalled()
    } finally {
      document.body.removeEventListener('keydown', outside)
    }
  })

  it('keeps composition confirmation and cancellation from saving or closing the drawer', async () => {
    const outside = vi.fn()
    const view = open()
    const input = view.findAll('input')[1]!
    document.body.addEventListener('keydown', outside)
    try {
      await input.trigger('compositionstart')
      await input.trigger('keydown', { key: 'Enter', isComposing: true })
      await input.trigger('keydown', { key: 'Escape', isComposing: true })
      expect(view.emitted('save')).toBeUndefined()
      expect(view.emitted('cancel')).toBeUndefined()
      expect(outside.mock.calls.some(([event]) => (event as KeyboardEvent).key === 'Escape')).toBe(false)
      await input.trigger('compositionend')
      await input.trigger('keydown', { key: 'Enter' })
      expect(view.emitted('save')).toEqual([[]])
    } finally {
      document.body.removeEventListener('keydown', outside)
    }
  })

  it('associates validation with both fields and offers labelled save and cancel buttons', async () => {
    const view = open('link', 'Enter a valid web address.')
    const alert = view.get('[role="alert"]')
    expect(alert.text()).toBe('Enter a valid web address.')
    const errorId = alert.attributes('id')
    expect(errorId).toBeTruthy()
    for (const input of view.findAll('input')) {
      expect(input.attributes('aria-describedby')?.split(' ')).toContain(errorId)
    }
    expect(view.get('select').element.labels?.[0]?.textContent).toContain('List')
    expect(view.findAll('button').some(button => button.text() === 'Delete link')).toBe(true)
    await view.get('button[aria-label="Save changes"]').trigger('click')
    expect(view.emitted('save')).toEqual([[]])
    await view.get('button[aria-label="Cancel editing"]').trigger('click')
    expect(view.emitted('cancel')).toEqual([[]])
  })
})
