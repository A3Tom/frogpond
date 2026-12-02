import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import LinkEntry from './LinkEntry.vue'
import type { LinkItem } from './model'
import type { PageDetails } from './browser'

const link: LinkItem = {
  id: 'reference', name: '', url: 'https://example.com/reference', listId: null,
}
const details: PageDetails = {
  title: 'Reference documentation', faviconUrl: 'chrome-extension://frogpond/_favicon/?pageUrl=https%3A%2F%2Fexample.com%2Freference&size=32',
}

describe('curated link entry', () => {
  it('prefers the custom name, then the visited page title, then the link address', async () => {
    const view = mount(LinkEntry, { props: { link: { ...link, name: 'My reference' }, details, managing: false } })
    expect(view.get('.cl-name').text()).toBe('My reference')
    expect(view.get('a').attributes()).toMatchObject({
      href: link.url, target: '_blank', rel: 'noopener noreferrer',
    })

    await view.setProps({ link })
    expect(view.get('.cl-name').text()).toBe('Reference documentation')
    await view.setProps({ details: undefined })
    expect(view.get('.cl-name').text()).toBe(link.url)
    expect(view.find('img').exists()).toBe(false)
    expect(view.get('svg.cl-placeholder').attributes()).toMatchObject({ 'aria-hidden': 'true', focusable: 'false' })
    view.unmount()
  })

  it('keeps a custom display name for an unvisited page with a placeholder favicon', () => {
    const view = mount(LinkEntry, { props: { link: { ...link, name: 'Read later' }, managing: false } })
    expect(view.get('.cl-name').text()).toBe('Read later')
    expect(view.find('img').exists()).toBe(false)
    expect(view.find('.cl-placeholder').exists()).toBe(true)
    view.unmount()
  })

  it('falls back when a favicon cannot load and retries when its source changes', async () => {
    const view = mount(LinkEntry, { props: { link, details, managing: false } })
    expect(view.get('img').attributes()).toMatchObject({ src: details.faviconUrl, alt: '' })
    await view.get('img').trigger('error')
    expect(view.find('img').exists()).toBe(false)
    expect(view.find('.cl-placeholder').exists()).toBe(true)
    expect(view.get('.cl-name').text()).toBe(details.title)

    const nextDetails = { ...details, faviconUrl: `${details.faviconUrl}&revision=2` }
    await view.setProps({ details: nextDetails })
    expect(view.get('img').attributes('src')).toBe(nextDetails.faviconUrl)
    expect(view.find('.cl-placeholder').exists()).toBe(false)
    view.unmount()
  })

  it('shows the favourite to the left of edit while managing', async () => {
    const view = mount(LinkEntry, { props: { link, details, managing: false } })
    expect(view.find('.cl-edit-button').exists()).toBe(false)
    expect(view.element.lastElementChild).toBe(view.get('.cl-favourite-button').element)
    await view.setProps({ managing: true })
    const edit = view.get('button[aria-label="Edit Reference documentation"]')
    expect(view.findAll('button').map(button => button.attributes('aria-label'))).toEqual(['Favourite Reference documentation', 'Edit Reference documentation'])
    expect(view.get('.cl-favourite-button').classes()).toContain('cl-favourite-visible')
    expect(view.get('.cl-favourite-button').element.nextElementSibling).toBe(edit.element)
    expect(view.element.lastElementChild).toBe(edit.element)
    await edit.trigger('click')
    expect(view.emitted('edit')).toHaveLength(1)
    await view.setProps({ managing: false })
    expect(view.find('.cl-edit-button').exists()).toBe(false)
    view.unmount()
  })

  it('starts editing a focused link with F2 without following the address', async () => {
    const view = mount(LinkEntry, { props: { link, details, managing: false } })
    const anchor = view.get('a')
    expect(anchor.attributes('aria-keyshortcuts')).toContain('F2')
    const event = new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true })
    anchor.element.dispatchEvent(event)
    expect(view.emitted('edit')).toHaveLength(1)
    expect(event.defaultPrevented).toBe(true)
    view.unmount()
  })

  it('toggles favourites independently from opening or editing the link', async () => {
    const view = mount(LinkEntry, { props: { link, details, managing: false } })
    const favourite = view.get('button[aria-label="Favourite Reference documentation"]')
    expect(favourite.attributes('aria-pressed')).toBe('false')
    await favourite.trigger('click')
    expect(view.emitted('favourite')).toHaveLength(1)
    expect(view.emitted('edit')).toBeUndefined()
    await view.setProps({ favourite: true })
    expect(favourite.attributes('aria-pressed')).toBe('true')
    expect(favourite.classes()).toContain('cl-favourite-visible')
    expect(favourite.attributes('title')).toBe('Remove from favourites')
    view.unmount()
  })
})
